'use strict';
// Шейдер «Жидкого стекла». Карточка — толстая пластина с выпуклой фаской: у края луч уходит внутрь,
// картинка сжимается и заворачивается; контур светится, ярче к свету и напротив него; само стекло чуть светлее фона.
// Углы — суперэллипс, как скругления у Apple. Рисуется один прямоугольник на карточку, вместе с тенью.

var LG_VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
var LG_FS = [
  'precision highp float;',
  'uniform vec2 uRes;uniform vec4 uBox,uMap;uniform float uR,uN,uD,uLight,uHas,uVeil,uDim,uFlat;uniform sampler2D uSoft,uSharp;',
  'float sd(vec2 p){vec2 q=abs(p)-uBox.zw*.5+uR;if(q.x>0.&&q.y>0.)return pow(pow(q.x,uN)+pow(q.y,uN),1./uN)-uR;return max(q.x,q.y)-uR;}',
  'vec3 wall(vec2 p,float m){vec2 u=(uMap.xy+p)/uMap.zw;return mix(texture2D(uSharp,u).rgb,texture2D(uSoft,u).rgb,m);}',
  'void main(){',
  ' vec2 pos=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y),p=pos-uBox.xy-uBox.zw*.5;',
  ' float d=sd(p),cov=clamp(.5-d,0.,1.);',
  ' float so=max(sd(p-vec2(0.,2.*uD)),0.)/(4.5*uD),sh=exp(-so*so)*mix(.3,.16,uLight)*(1.-cov);',
  ' if(cov<=0.){gl_FragColor=vec4(0.,0.,0.,sh);return;}',
  ' vec2 n=normalize(vec2(sd(p+vec2(1.,0.))-sd(p-vec2(1.,0.)),sd(p+vec2(0.,1.))-sd(p-vec2(0.,1.)))+1e-5);',
  ' float e=max(-d,0.)/uD,B=min(20.,uBox.w/uD*.42),t=clamp(e/B,0.,1.),u=1.-t;',
  ' vec3 c;float al=1.;',
  ' if(uHas>.5){',
  '  float s=B*1.45*pow(u,2.3)*uD,m=smoothstep(.1,1.,t);',
  '  c=vec3(wall(pos-n*s*.97,m).r,wall(pos-n*s,m).g,wall(pos-n*s*1.03,m).b);',
  '  float g=dot(c,vec3(.299,.587,.114));c=clamp(mix(vec3(g),c,1.2),0.,1.);',
  '  c=mix(c,vec3(1.),uVeil)*(1.-uDim);',
  ' }else{c=vec3(mix(.32,.97,uLight));al=uFlat;}',
  ' c*=1.-mix(.16,.05,uLight)*exp(-pow((e-3.2)/2.4,2.));',              // под кромкой тоньше тень: видна толщина
  ' float nl=dot(n,vec2(-.5,-.866)),f=nl>0.?nl:-nl*.75;',
  ' float hi=exp(-pow((e-.55)/.75,2.))*(.26+.62*f*f)+u*u*.1*max(nl,0.);', // линия по контуру и свечение к свету
  ' hi=clamp(hi*mix(1.,1.3,uLight),0.,.95);',
  ' c=mix(c,vec3(1.),hi);al=mix(al,1.,hi);',
  ' gl_FragColor=vec4(c*al*cov,al*cov+sh);',
  '}'].join('\n');

function lgGl(cv) {
  var gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, powerPreference: 'low-power' });
  if (!gl) return null;
  var sh = function (type, src) { var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s); };
  var pr = gl.createProgram(); sh(gl.VERTEX_SHADER, LG_VS); sh(gl.FRAGMENT_SHADER, LG_FS); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  var at = gl.getAttribLocation(pr, 'p'), U = {}, tex = [gl.createTexture(), gl.createTexture()];
  gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 2, gl.FLOAT, false, 0, 0);
  ['uRes', 'uBox', 'uMap', 'uR', 'uN', 'uD', 'uLight', 'uHas', 'uVeil', 'uDim', 'uFlat', 'uSoft', 'uSharp'].forEach(function (k) { U[k] = gl.getUniformLocation(pr, k); });
  gl.uniform1i(U.uSoft, 0); gl.uniform1i(U.uSharp, 1);
  return {
    // soft и sharp — экран с обоями, матовый и почти резкий
    walls: function (soft, sharp) {
      [soft, sharp].forEach(function (c, i) {
        gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex[i]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, c);
        [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]].forEach(function (x) { gl.texParameteri(gl.TEXTURE_2D, x[0], x[1]); });
      });
    },
    // o: { W, H, d, light, has, flat, at }; карточки: { x, y, w, h, r, veil, dim }
    draw: function (o, list) {
      gl.viewport(0, 0, o.W, o.H); gl.disable(gl.SCISSOR_TEST); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.SCISSOR_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform2f(U.uRes, o.W, o.H); gl.uniform1f(U.uD, o.d); gl.uniform1f(U.uLight, o.light ? 1 : 0); gl.uniform1f(U.uHas, o.has ? 1 : 0); gl.uniform1f(U.uFlat, o.flat);
      if (o.at) gl.uniform4f(U.uMap, o.at.x, o.at.y, o.at.w, o.at.h);
      var m = Math.ceil(12 * o.d);
      list.forEach(function (q) {
        var pill = q.r >= Math.min(q.w, q.h) / 2 - 1; // капсула круглая, у остальных угол плавнее круга
        gl.scissor(q.x - m, o.H - q.y - q.h - m, q.w + 2 * m, q.h + 2 * m);
        gl.uniform4f(U.uBox, q.x, q.y, q.w, q.h);
        gl.uniform1f(U.uR, pill ? q.r : Math.min(q.r * 1.3, q.w / 2, q.h / 2)); gl.uniform1f(U.uN, pill ? 2 : 2.8);
        gl.uniform1f(U.uVeil, q.veil); gl.uniform1f(U.uDim, q.dim);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      });
    },
    lose: function () { var x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
  };
}
