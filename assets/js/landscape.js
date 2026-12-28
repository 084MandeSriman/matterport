import * as THREE from 'three';

// A camera-centred dome and a ground plane share a tiled noise map.
const vertexShader = `
varying vec3 world;
void main(){
  vec4 p=modelMatrix*vec4(position,1.);
  world=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const common = `
varying vec3 world;
uniform sampler2D grain;
uniform float daylight, dusk, clouds, drift;
uniform vec3 lightDir;
float n(vec2 p){return texture2D(grain,p/256.).r;}
float terrain(vec2 p){
  return .51*n(p)+.26*n(p*2.1)+.14*n(p*4.3)+.09*n(p*10.);
}
vec3 horizon(){
  vec3 h=mix(vec3(.11,.17,.28),vec3(.89,.94,.99),daylight);
  h=mix(h,vec3(1.,.58,.32),dusk);
  return mix(h,vec3(.13+.67*daylight),clouds*.65);
}
`;
const sky = common + `
void main(){
  vec3 d=normalize(world-cameraPosition);
  float h=max(d.y,0.);
  vec3 top=mix(vec3(.012,.027,.09),vec3(.12,.42,.77),daylight);
  top=mix(top,vec3(.19,.21,.41),dusk);
  vec3 c=mix(horizon(),top,1.-exp(-4.*h));
  vec2 uv=d.xz/(h+.09);
  vec2 stars=d.xz/(1.+h)*430.;
  float sparkle=smoothstep(.992,1.,n(floor(stars)+.5));
  c+=sparkle*(1.-smoothstep(.02,.32,length(fract(stars)-.5)))*(1.-daylight)*smoothstep(.02,.3,h);
  float r=distance(lightDir,d);
  c+=mix(vec3(.23,.31,.48),vec3(1.,.72,.4),daylight)*(exp(-r*6.)*.55+exp(-r*28.)*.65);
  c=mix(c,vec3(1.,.98,.88),1.-smoothstep(.016,.018,r));
  vec2 p=uv*2.4+vec2(drift,0.);
  float f=terrain(p)+.045*n(p*25.);
  float mask=smoothstep(.62-.48*clouds,.78-.48*clouds,f)*smoothstep(.005,.14,h);
  vec3 vapor=mix(vec3(.1,.14,.22),vec3(.99,.99,1.),daylight);
  vapor=mix(vapor,vec3(.98,.67,.5),dusk);
  c=mix(c,vapor*(1.23-.38*f-.18*clouds),mask);
  if(h<.23){
    vec2 a=normalize(d.xz);
    float ridge=.016+.15*terrain(a*6.);
    float trees=.008+.065*terrain(a*23.)+.014*n(a*210.);
    c=mix(c,horizon()*.78+vec3(.0,.015,.025),1.-smoothstep(ridge,ridge+.003,h));
    c=mix(c,horizon()*.47+vec3(.0,.06,.015)*daylight,1.-smoothstep(trees,trees+.002,h));
  }
  gl_FragColor=vec4(c,1.);
}`;
const land = common + `
void main(){
  vec2 p=world.xz;
  vec2 bounds=abs(p-vec2(3.53,-7.85))-vec2(3.54,7.86);
  float edge=length(max(bounds,0.));
  float paving=min(edge-.95,max(abs(p.x-3.53)-3.54,abs(p.y-3.)-3.));
  float mottling=terrain(p*.55);
  float fine=n(p*75.);
  vec3 lawn=mix(vec3(.17,.29,.11),vec3(.58,.66,.33),mottling*.68+fine*.32);
  vec2 tile=p*1.25;
  vec2 seam=abs(fract(tile+.5)-.5);
  float grout=1.-smoothstep(.002,.007+fwidth(tile.x),min(seam.x,seam.y));
  vec3 stone=vec3(.73,.71,.66)*(.84+.12*n(floor(tile)+.5)+.08*fine-.17*grout);
  vec3 c=mix(stone,lawn,smoothstep(-.01,.01,paving));
  c*=mix(vec3(.17,.23,.36),vec3(1.),daylight)*(1.-.13*clouds);
  c*=1.-.57*exp(-edge*2.3);
  c+=vec3(.38,.23,.09)*(1.-daylight)*exp(-.18*dot(p-vec2(6.,0.),p-vec2(6.,0.)));
  c=mix(c,horizon()*.47+vec3(.0,.06,.015)*daylight,smoothstep(18.,135.,distance(world,cameraPosition)));
  gl_FragColor=vec4(c,1.);
}`;

export function createLandscape(scene, sun, hemi, renderer) {
  const noise = new THREE.DataTexture(crypto.getRandomValues(new Uint8Array(65536)),256,256,THREE.RedFormat);
  noise.wrapS = noise.wrapT = THREE.RepeatWrapping;
  noise.magFilter = THREE.LinearFilter;
  noise.minFilter = THREE.LinearMipMapLinearFilter;
  noise.generateMipmaps = noise.needsUpdate = true;
  const uniforms = {grain:{value:noise},lightDir:{value:new THREE.Vector3()},
    daylight:{value:1},dusk:{value:0},clouds:{value:.32},drift:{value:0}};
  const group = new THREE.Group();
  scene.add(group);
  function surface(geometry,fragmentShader,side){
    const mesh = new THREE.Mesh(geometry,new THREE.ShaderMaterial({
      uniforms,vertexShader,fragmentShader,side,toneMapped:false
    }));
    group.add(mesh);
    return mesh;
  }
  const dome = surface(new THREE.SphereGeometry(390,48,24),sky,THREE.BackSide);
  const ground = surface(new THREE.PlaneGeometry(420,420),land,THREE.FrontSide);
  ground.rotation.x = -Math.PI/2;
  ground.position.y = -.015;
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(52,52),new THREE.ShadowMaterial({opacity:.32}));
  shade.rotation.x = -Math.PI/2;
  shade.position.set(3.5,-.012,-8);
  shade.receiveShadow = true;
  group.add(shade);

  const time = document.querySelector('#skyTime');
  document.querySelector('#skySettings').addEventListener('click',e=>e.stopPropagation());
  let plan = false;
  function update(){
    const date = new Date();
    const hour = date.getHours()+date.getMinutes()/60;
    const phase = time.value === 'auto' ? (hour-6)/12 : Number(time.value);
    const elevation = Math.sin(Math.PI*phase);
    const day = THREE.MathUtils.smoothstep(elevation,-.15,.19);
    const sunset = 1-THREE.MathUtils.smoothstep(Math.abs(elevation-.03),0,.24);
    const cloud = .37;
    uniforms.daylight.value=day;
    uniforms.dusk.value=sunset*(1-cloud*.65);
    uniforms.clouds.value=cloud;

    const dir=uniforms.lightDir.value.set(Math.cos(Math.PI*phase),
      Math.max(.08,Math.abs(elevation)),.54).normalize();
    sun.position.set(8,12,6);
    sun.color.setHex(0xfff4e5);
    sun.intensity=.85;
    hemi.intensity=.35;
    scene.environmentIntensity=.55;
    if(!plan){
      sun.position.copy(dir).multiplyScalar(24);
      sun.color.setHex(0xa6c5ff).lerp(new THREE.Color(0xfff4e5),day)
        .lerp(new THREE.Color(0xffaa65),uniforms.dusk.value);
      sun.intensity=(.09+.83*day)*(1-.8*cloud);
      hemi.intensity=.16+.19*day;
      scene.environmentIntensity=.29+.26*day;
      shade.material.opacity=.06+.36*day*(1-cloud);
    }
    renderer.shadowMap.needsUpdate=true;
  }
  time.onchange=update;
  setInterval(update,60000);
  update();
  return (camera,isPlan,dt)=>{
    if(plan!==isPlan){
      plan=isPlan;
      group.visible=!plan;
      update();
    }
    dome.position.copy(camera.position);
    uniforms.drift.value+=dt*.012;
  };
}
