import * as THREE from 'three'

export const HERO_W = 1672
export const HERO_H = 626
const K = 0.5
export const SHEET_ORIGIN = { x: 446, y: 100, w: 1030, h: 490 }

export type SheetSpec = {
  name: string
  to: number
  lab: [number, number]
  pts: [number, number][]
  c: [number, number]
}

export const HERO_SHEETS: SheetSpec[] = [
  [
    'RESEARCH',
    6720,
    [668, 448] as [number, number],
    '46,910 200,893 350,855 470,785 560,660 640,510 700,388 1000,372 1222,356 1262,430 1286,510 1292,590 1275,690 1245,745 1180,840 1060,915 900,900 700,893 400,925 200,925',
  ],
  [
    'WORK',
    4000,
    [1262, 282] as [number, number],
    '915,372 940,310 990,235 1045,200 1110,204 1200,222 1330,268 1470,330 1530,325 1600,370 1700,430 1808,505 1710,538 1620,585 1530,650 1450,720 1320,750 1230,850 1100,915 1180,840 1245,745 1275,690 1292,590 1286,510 1262,430 1222,356',
  ],
  [
    'JOURNEY',
    2000,
    [1488, 213] as [number, number],
    '1196,217 1240,165 1300,132 1390,124 1470,150 1600,195 1720,240 1828,305 1825,470 1808,505 1700,430 1600,370 1530,325 1470,330 1330,268',
  ],
  [
    'ABOUT',
    720,
    [1722, 100] as [number, number],
    '1415,127 1480,75 1560,55 1700,34 1800,50 1945,98 1985,170 2005,235 1990,290 1930,360 1830,420 1828,305 1720,240 1600,195 1470,150',
  ],
].map((a) => {
  const pts = (a[3] as string)
    .split(' ')
    .map((q) => q.split(',').map(Number) as [number, number])
  const c = pts.reduce<[number, number]>(
    (m, q) => [m[0] + q[0] / pts.length, m[1] + q[1] / pts.length],
    [0, 0],
  )
  return {
    name: a[0] as string,
    to: a[1] as number,
    lab: a[2] as [number, number],
    pts,
    c,
  }
})

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const ramp = (x: number, a: number, b: number) => clamp((x - a) / (b - a))
const out = (x: number) => 1 - Math.pow(1 - x, 3)
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)

export type ThreadHeroGL = {
  dispose: () => void
  draw: (u: number, hv: [number, number, number, number], t: number, lightMode?: boolean) => void
}

export function createThreadHeroGL(cv: HTMLCanvasElement, onFail: () => void): ThreadHeroGL {
  const R = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true })
  R.outputColorSpace = THREE.LinearSRGBColorSpace
  R.setClearColor(0x000000, 0)

  const scene = new THREE.Scene()
  const cam = new THREE.OrthographicCamera(0, HERO_W, 0, HERO_H, -2000, 2000)
  cam.position.z = 1000

  let ready = 0
  const loader = new THREE.TextureLoader()
  const load = (src: string) => {
    const t = loader.load(
      src,
      () => {
        ready++
      },
      undefined,
      onFail,
    )
    t.colorSpace = THREE.NoColorSpace
    t.flipY = false
    t.generateMipmaps = false
    t.minFilter = THREE.LinearFilter
    return t
  }

  const openT = load('/thread/sheets-open.webp')
  const closedT = load('/thread/scroll-closed.webp')

  const masks = HERO_SHEETS.map((s) => {
    const c = document.createElement('canvas')
    c.width = 1030
    c.height = 490
    const x = c.getContext('2d')!
    x.fillStyle = '#000'
    x.fillRect(0, 0, 1030, 490)
    x.filter = 'blur(1.2px)'
    x.fillStyle = '#fff'
    x.beginPath()
    s.pts.forEach((q, i) => (i ? x.lineTo(q[0] * K, q[1] * K) : x.moveTo(q[0] * K, q[1] * K)))
    x.fill()
    const t = new THREE.CanvasTexture(c)
    t.flipY = false
    t.generateMipmaps = false
    t.minFilter = THREE.LinearFilter
    return t
  })

  const plane = (x: number, y: number, w: number, h: number, sx: number, sy: number) => {
    const g = new THREE.BufferGeometry()
    const p: number[] = []
    const uv: number[] = []
    const ix: number[] = []
    for (let j = 0; j <= sy; j++) {
      for (let i = 0; i <= sx; i++) {
        p.push(x + (w * i) / sx, y + (h * j) / sy, 0)
        uv.push(i / sx, j / sy)
      }
    }
    for (let j = 0; j < sy; j++) {
      for (let i = 0; i < sx; i++) {
        const a = j * (sx + 1) + i
        const b = a + sx + 1
        ix.push(a, b, a + 1, b, b + 1, a + 1)
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setIndex(ix)
    return g
  }

  const mat = (
    uniforms: Record<string, THREE.IUniform>,
    vertexShader: string,
    fragmentShader: string,
  ) =>
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

  const VS = 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}'

  const full = mat(
    {
      map: { value: openT },
      m0: { value: masks[0] },
      m1: { value: masks[1] },
      m2: { value: masks[2] },
      m3: { value: masks[3] },
      h: { value: new THREE.Vector4() },
      o: { value: 0 },
      light: { value: 0 },
    },
    VS,
    `varying vec2 v;uniform sampler2D map,m0,m1,m2,m3;uniform vec4 h;uniform float o,light;
     float m(vec2 p){return clamp(texture2D(m0,p).r*h.x+texture2D(m1,p).r*h.y+texture2D(m2,p).r*h.z+texture2D(m3,p).r*h.w,0.,1.);}
     void main(){vec3 c=texture2D(map,v).rgb;float k=m(v),e=0.,halo=0.;
       float uMask=clamp(texture2D(m0,v).r+texture2D(m1,v).r+texture2D(m2,v).r+texture2D(m3,v).r,0.,1.);
       for(int i=0;i<12;i++){float a=float(i)*.5236;vec2 d=vec2(cos(a)/1030.,sin(a)/490.);e+=abs(k-m(v+d*3.));halo+=m(v+d*11.);}
       e/=12.;halo/=12.;float mx=max(c.r,max(c.g,c.b));float lit=smoothstep(.08,.35,max(c.r,c.g));
       float darkAlpha=smoothstep(.006,.05,mx);
       float lightAlpha=max(uMask*smoothstep(.008,.032,mx),smoothstep(.24,.40,mx));
       float alpha=mix(darkAlpha,lightAlpha,light);
       vec3 warmShadow=max(c,vec3(.28,.20,.14));
       vec3 lifted=mix(c,mix(warmShadow,c*1.12,smoothstep(.12,.45,mx)),light);
       vec3 rimCol=mix(vec3(1.,.66,.34),vec3(.92,.36,.22),light);
       lifted=lifted*(1.+mix(.13,.08,light)*k)+rimCol*(e*mix(1.7,.95,light)*(.25+.75*lit)+halo*(1.-k)*mix(.22,.1,light));
       gl_FragColor=vec4(lifted,o*alpha);}`,
  )
  const fullMesh = new THREE.Mesh(
    plane(SHEET_ORIGIN.x, SHEET_ORIGIN.y, SHEET_ORIGIN.w, SHEET_ORIGIN.h, 1, 1),
    full,
  )
  fullMesh.renderOrder = 5
  scene.add(fullMesh)

  const PC: [number, number] = [1130, 340]
  const sheets = HERO_SHEETS.map((s, i) => {
    const u = {
      map: { value: openT },
      mask: { value: masks[i] },
      e: { value: 0 },
      o: { value: 0 },
      light: { value: 0 },
      c: { value: new THREE.Vector2(SHEET_ORIGIN.x + s.c[0] * K, SHEET_ORIGIN.y + s.c[1] * K) },
      pc: { value: new THREE.Vector2(...PC) },
      th: { value: [-0.9, -0.55, 0.5, 0.95][i] },
    }
    const m = new THREE.Mesh(
      plane(SHEET_ORIGIN.x, SHEET_ORIGIN.y, SHEET_ORIGIN.w, SHEET_ORIGIN.h, 160, 76),
      mat(
        u,
        `varying vec2 v;varying float sh;uniform float e,th;uniform vec2 c,pc;
         void main(){v=uv;vec2 d=position.xy-c;float q=1.-e;
           float k=.017*q+.00001;float a=d.x*k;d.x=sin(a)/k;d.y+=(1.-cos(a))*38.*q;
           d*=mix(.52,1.,e);float r=th*q;d=mat2(cos(r),sin(r),-sin(r),cos(r))*d;
           vec2 p=mix(pc,c,e)+d;p.y-=sin(e*3.14159)*34.;
           sh=1.-.55*q*abs(sin(a))-.1*q;
           gl_Position=projectionMatrix*modelViewMatrix*vec4(p,0.,1.);}`,
        `varying vec2 v;varying float sh;uniform sampler2D map,mask;uniform float o,light;
         void main(){vec3 col=texture2D(map,v).rgb;float mx=max(col.r,max(col.g,col.b));
           float a=texture2D(mask,v).r*smoothstep(mix(.015,.008,light),mix(.07,.032,light),mx);
           vec3 warmShadow=max(col,vec3(.28,.20,.14));
           vec3 c=mix(col,mix(warmShadow,col*1.12,smoothstep(.12,.45,mx)),light);
           gl_FragColor=vec4(c*mix(sh,mix(1.,sh,.65),light),a*o);}`,
      ),
    )
    m.renderOrder = 4 - i
    scene.add(m)
    return { m, u }
  })

  const cu = { map: { value: closedT }, o: { value: 1 }, burn: { value: 0 }, light: { value: 0 } }
  const packet = new THREE.Mesh(
    plane(-227 * 0.92, -215 * 0.92, 460 * 0.92, 440 * 0.92, 1, 1),
    mat(
      cu,
      VS,
      `varying vec2 v;uniform sampler2D map;uniform float o,burn,light;
       float n(vec2 p){return fract(sin(dot(floor(p),vec2(12.99,78.23)))*43758.5);}
       float nz(vec2 p){vec2 f=fract(p);f=f*f*(3.-2.*f);return mix(mix(n(p),n(p+vec2(1,0)),f.x),mix(n(p+vec2(0,1)),n(p+vec2(1,1)),f.x),f.y);}
       void main(){vec3 c=texture2D(map,v).rgb;float mx=max(c.r,max(c.g,c.b));float g=nz(v*9.)*.7+nz(v*27.)*.3;
         float keep=smoothstep(burn*1.2-.1,burn*1.2,g+.001);
         float rim=(1.-smoothstep(0.,.09,g-(burn*1.2-.1)))*step(.01,burn)*step(.06,c.r);
         float alpha=smoothstep(mix(.006,.07,light),mix(.05,.20,light),mx)*keep;
         vec3 col=(c*mix(1.,1.12,light*smoothstep(.07,.28,mx))+vec3(1.,.6,.3)*rim*.7)*keep;
         gl_FragColor=vec4(col,o*alpha);}`,
    ),
  )
  packet.position.set(PC[0], PC[1] + 2, 0)
  packet.renderOrder = 6
  scene.add(packet)

  scene.add(new THREE.AmbientLight(0xffffff, 0.9))
  const dl = new THREE.DirectionalLight(0xffe2c4, 1.8)
  dl.position.set(-1, -1, 1.5)
  scene.add(dl)

  const loops = [0, 1, 2].map((i) => {
    const pts: THREE.Vector3[] = []
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2
      pts.push(
        new THREE.Vector3(
          Math.cos(a) * (150 + i * 14),
          Math.sin(a) * (46 + i * 9) + Math.sin(a * 3 + i) * 7,
          Math.sin(a) * 90,
        ),
      )
    }
    const m = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 200, 2.1, 8, true),
      new THREE.MeshStandardMaterial({
        color: 0xc2130c,
        emissive: 0x4a0402,
        roughness: 0.65,
        transparent: true,
        side: THREE.DoubleSide,
        depthTest: false,
      }),
    )
    m.renderOrder = 7
    scene.add(m)
    return m
  })

  const px = Math.min(2, 0.76555 * (window.devicePixelRatio || 1) * 1.25)
  R.setPixelRatio(1)
  R.setSize(Math.round(HERO_W * px), Math.round(HERO_H * px), false)

  return {
    dispose() {
      R.dispose()
      openT.dispose()
      closedT.dispose()
      masks.forEach((m) => m.dispose())
    },
    draw(u, hv, t, lightMode = false) {
      const lm = lightMode ? 1 : 0
      const settle = ramp(u, 0.93, 1)
      full.uniforms.o.value = settle
      full.uniforms.light.value = lm
      full.uniforms.h.value.set(...hv)
      sheets.forEach((s, i) => {
        const p = ramp(u, 0.14 + i * 0.085, 0.62 + i * 0.1)
        s.u.e.value = ease(p)
        s.u.o.value = ramp(p, 0, 0.22) * (settle < 1 ? 1 : 0)
        s.u.light.value = lm
      })
      const wind = ramp(u, 0, 0.2)
      const go = ramp(u, 0.22, 0.52)
      packet.rotation.z = Math.sin(u * 90) * 0.025 * wind * (1 - go) - 0.5 * ease(go)
      packet.scale.setScalar(1 + 0.05 * wind - 0.35 * ease(go))
      cu.o.value = 1 - ramp(u, 0.24, 0.44)
      cu.light.value = lm
      packet.visible = u < 0.45
      loops.forEach((m, i) => {
        const p = ramp(u, 0.08 + i * 0.03, 0.55 + i * 0.04)
        const e = out(p)
        m.visible = p > 0 && p < 1
        m.material.opacity = ramp(p, 0, 0.1) * (1 - ramp(p, 0.3, 0.7))
        m.position.set(PC[0] - e * (90 + i * 70), PC[1] + e * (40 - i * 30), 0)
        m.scale.set(0.86 + e * (0.9 + i * 0.2), 0.86 + e * 0.5, 1)
        m.rotation.set(e * (0.9 - i * 0.7), e * 1.1, -0.42 + e * (i - 1) * 0.7 + Math.sin(t + i) * 0.03)
      })
      if (ready >= 2) R.render(scene, cam)
    },
  }
}
