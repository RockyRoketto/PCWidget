package main

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// WeatherStat — то, что уходит странице. Поле Weather в Stats пустое, пока плитка выключена или данных нет.
type WeatherStat struct {
	City  string       `json:"city"`
	Temp  float64      `json:"temp"`
	Feels float64      `json:"feels"`
	Desc  string       `json:"desc"`
	Icon  string       `json:"icon"`            // sun, cloud, fog, rain, snow, storm
	Power int          `json:"power,omitempty"` // сила для фона плитки: 1 слабо, 2 умеренно, 3 сильно; у облачности 1 — переменная
	Night bool         `json:"night,omitempty"` // сейчас тёмное время суток
	Days  []WeatherDay `json:"days,omitempty"`  // прогноз на неделю, первый день = сегодня
}

// WeatherDay — прогноз на один день.
type WeatherDay struct {
	Date string  `json:"date"` // 2006-01-02
	Min  float64 `json:"min"`
	Max  float64 `json:"max"`
	Icon string  `json:"icon"`
}

const (
	weatherEvery = 25 * time.Minute
	weatherRetry = 2 * time.Minute
)

// wmoInfo переводит код погоды WMO (Open-Meteo) в описание и ключ иконки.
func wmoInfo(code int) (desc, icon string) {
	switch {
	case code == 0:
		return tr("ясно"), "sun"
	case code == 1 || code == 2:
		return tr("переменная облачность"), "cloud"
	case code == 3:
		return tr("пасмурно"), "cloud"
	case code == 45 || code == 48:
		return tr("туман"), "fog"
	case code >= 51 && code <= 57:
		return tr("морось"), "rain"
	case code >= 61 && code <= 67, code >= 80 && code <= 82:
		return tr("дождь"), "rain"
	case code >= 71 && code <= 77, code == 85 || code == 86:
		return tr("снег"), "snow"
	case code >= 95:
		return tr("гроза"), "storm"
	}
	return "", "cloud"
}

var errCityNotFound = errors.New("город не найден")

// parseGeocode достаёт координаты первого найденного города.
func parseGeocode(b []byte) (name string, lat, lon float64, err error) {
	var r struct {
		Results []struct {
			Name      string  `json:"name"`
			Latitude  float64 `json:"latitude"`
			Longitude float64 `json:"longitude"`
		} `json:"results"`
	}
	if err = json.Unmarshal(b, &r); err != nil {
		return
	}
	if len(r.Results) == 0 {
		return "", 0, 0, errCityNotFound
	}
	g := r.Results[0]
	return g.Name, g.Latitude, g.Longitude, nil
}

// wmoPower — сила явления по коду WMO: от неё зависит густота дождя, снега и облаков на фоне плитки.
func wmoPower(code int) int {
	switch code {
	case 0:
		return 0
	case 1, 2, 45, 51, 56, 61, 66, 71, 77, 80, 85:
		return 1
	case 55, 57, 65, 67, 75, 82, 86, 96, 99:
		return 3
	}
	return 2
}

// parseForecast разбирает блок current ответа Open-Meteo.
func parseForecast(city string, b []byte) (*WeatherStat, error) {
	var r struct {
		Current *struct {
			Temp  float64 `json:"temperature_2m"`
			Feels float64 `json:"apparent_temperature"`
			Code  int     `json:"weather_code"`
			Day   *int    `json:"is_day"`
		} `json:"current"`
		Daily *struct {
			Time []string  `json:"time"`
			Code []int     `json:"weather_code"`
			Max  []float64 `json:"temperature_2m_max"`
			Min  []float64 `json:"temperature_2m_min"`
		} `json:"daily"`
	}
	if err := json.Unmarshal(b, &r); err != nil {
		return nil, err
	}
	if r.Current == nil {
		return nil, errors.New(tr("нет данных о погоде"))
	}
	d, ic := wmoInfo(r.Current.Code)
	st := &WeatherStat{City: city, Temp: r.Current.Temp, Feels: r.Current.Feels, Desc: d, Icon: ic, Power: wmoPower(r.Current.Code)}
	st.Night = r.Current.Day != nil && *r.Current.Day == 0
	if dl := r.Daily; dl != nil {
		n := min(len(dl.Time), len(dl.Code), len(dl.Max), len(dl.Min), 7)
		for i := 0; i < n; i++ {
			_, icon := wmoInfo(dl.Code[i])
			st.Days = append(st.Days, WeatherDay{Date: dl.Time[i], Min: dl.Min[i], Max: dl.Max[i], Icon: icon})
		}
	}
	return st, nil
}

// ---- сервис: запросы в интернет идут только пока город задан (плитка включена) ----

type weatherCache struct {
	Query string       `json:"query"`
	Lang  string       `json:"lang,omitempty"` // язык описания и названия
	At    time.Time    `json:"at"`
	Stat  *WeatherStat `json:"stat"`
}

type weatherSvc struct {
	mu       sync.Mutex
	query    string // название города из настроек; пусто = плитка выключена, в сеть не ходим
	cur      *WeatherStat
	curQuery string    // для какого названия получены данные
	at       time.Time // когда получены
	errQuery string    // для какого названия последний запрос не удался
	errKind  string    // "notfound" или "error"
	wake     chan struct{}
	next     time.Time // не раньше этого момента пробовать снова
}

func startWeather() *weatherSvc {
	w := &weatherSvc{wake: make(chan struct{}, 1)}
	if b, err := os.ReadFile(weatherCachePath()); err == nil {
		var c weatherCache
		if json.Unmarshal(b, &c) == nil && c.Stat != nil {
			if c.Lang == weatherLang() || (c.Lang == "" && !langEN) {
				w.cur, w.curQuery, w.at = c.Stat, c.Query, c.At
			}
		}
	}
	go w.loop()
	return w
}

// setCity вызывается страницей: пустое имя выключает запросы.
func (w *weatherSvc) setCity(city string) {
	city = strings.TrimSpace(city)
	w.mu.Lock()
	defer w.mu.Unlock()
	if city != w.query {
		w.query = city
		w.next = time.Time{}
		select {
		case w.wake <- struct{}{}:
		default:
		}
	}
}

// state для страницы: "" (выключено), loading, ok, notfound, error.
func (w *weatherSvc) state() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	switch {
	case w.query == "":
		return ""
	case w.cur != nil && strings.EqualFold(w.curQuery, w.query):
		return "ok"
	case w.errKind != "" && strings.EqualFold(w.errQuery, w.query):
		return w.errKind
	}
	return "loading"
}

func (w *weatherSvc) get() *WeatherStat {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.query == "" || w.cur == nil || !strings.EqualFold(w.curQuery, w.query) {
		return nil
	}
	return w.cur
}

// needFetch: пора ли идти в сеть (вызывать под замком).
func (w *weatherSvc) needFetch(now time.Time) bool {
	if w.query == "" || now.Before(w.next) {
		return false
	}
	// кэш от старой версии без прогноза обновляем сразу
	return w.cur == nil || len(w.cur.Days) == 0 || !strings.EqualFold(w.curQuery, w.query) || now.Sub(w.at) >= weatherEvery
}

func (w *weatherSvc) loop() {
	tick := time.NewTicker(5 * time.Second)
	for {
		select {
		case <-tick.C:
		case <-w.wake:
		}
		w.mu.Lock()
		q, need := w.query, w.needFetch(time.Now())
		w.mu.Unlock()
		if !need {
			continue
		}
		st, err := fetchWeather(q)
		w.mu.Lock()
		if err != nil {
			logf("weather: %v", err)
			w.next = time.Now().Add(weatherRetry)
			w.errQuery, w.errKind = q, "error"
			if errors.Is(err, errCityNotFound) {
				w.errKind = "notfound"
			}
		} else {
			w.errKind = ""
			w.cur, w.curQuery, w.at = st, q, time.Now()
			w.next = time.Time{}
			saveWeatherCache(weatherCache{Lang: weatherLang(), Query: q, At: w.at, Stat: st})
		}
		w.mu.Unlock()
	}
}

var httpClient = &http.Client{Timeout: 10 * time.Second}

func httpGet(u string) ([]byte, error) {
	resp, err := httpClient.Get(u)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, errors.New("HTTP " + resp.Status)
	}
	return io.ReadAll(io.LimitReader(resp.Body, 1<<20))
}

func fetchWeather(city string) (*WeatherStat, error) {
	g, err := httpGet("https://geocoding-api.open-meteo.com/v1/search?count=1&language=" + weatherLang() + "&format=json&name=" + url.QueryEscape(city))
	if err != nil {
		return nil, err
	}
	name, lat, lon, err := parseGeocode(g)
	if err != nil {
		return nil, err
	}
	f, err := httpGet("https://api.open-meteo.com/v1/forecast?timezone=auto&current=temperature_2m,apparent_temperature,weather_code,is_day" +
		"&daily=weather_code,temperature_2m_max,temperature_2m_min&forecast_days=7" +
		"&latitude=" + strconv.FormatFloat(lat, 'f', 4, 64) + "&longitude=" + strconv.FormatFloat(lon, 'f', 4, 64))
	if err != nil {
		return nil, err
	}
	return parseForecast(name, f)
}

func weatherCachePath() string {
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	return filepath.Join(dir, "pcwidget", "weather.json")
}

func saveWeatherCache(c weatherCache) {
	p := weatherCachePath()
	if os.MkdirAll(filepath.Dir(p), 0o755) != nil {
		return
	}
	if b, err := json.Marshal(c); err == nil {
		_ = os.WriteFile(p, b, 0o644)
	}
}
