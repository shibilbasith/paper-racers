/**
 * Miniature "tilt-shift" look: a sharp band around the focus (the player's car)
 * with soft blur growing towards the top and bottom, plus a light vignette.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/** Separable 13-tap gaussian whose radius grows with distance from the focus band. */
const TiltShiftShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStep: { value: new THREE.Vector2(1 / 1024, 0) },
    uFocus: { value: 0.5 }, // uv.y of the sharp band centre
    uBand: { value: 0.14 }, // half-height of the sharp band
    uAmount: { value: 1.6 }, // max blur scale (in texels per tap step)
    uVignette: { value: 0 },
    uGrade: { value: 0 }, // 0 = none, 1 = soft warm "photographed miniature" grade
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uStep;
    uniform float uFocus, uBand, uAmount, uVignette, uGrade;
    varying vec2 vUv;
    void main() {
      float d = max(0.0, abs(vUv.y - uFocus) - uBand);
      float k = smoothstep(0.0, 0.42, d) * uAmount;
      vec4 c = texture2D(tDiffuse, vUv) * 0.1964825501511404;
      if (k > 0.001) {
        // per-pixel jitter of the tap spacing turns wide-kernel ghosting into soft grain
        float jit = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        k *= 0.7 + 0.6 * jit;
        vec2 o1 = uStep * k * 1.411764705882353;
        vec2 o2 = uStep * k * 3.2941176470588234;
        vec2 o3 = uStep * k * 5.176470588235294;
        c += (texture2D(tDiffuse, vUv + o1) + texture2D(tDiffuse, vUv - o1)) * 0.2969069646728344;
        c += (texture2D(tDiffuse, vUv + o2) + texture2D(tDiffuse, vUv - o2)) * 0.09447039785044732;
        c += (texture2D(tDiffuse, vUv + o3) + texture2D(tDiffuse, vUv - o3)) * 0.010381362401148057;
      } else {
        c = texture2D(tDiffuse, vUv);
      }
      if (uGrade > 0.0) {
        // linear-space grade: soften saturation, warm the mids, lift the shadows a touch
        float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
        vec3 g = mix(vec3(l), c.rgb, 0.84);
        g *= vec3(1.045, 1.0, 0.93);
        g = g + (1.0 - g) * 0.035 * (1.0 - smoothstep(0.0, 0.25, l)) * c.a;
        c.rgb = mix(c.rgb, g, uGrade);
      }
      if (uVignette > 0.0) {
        vec2 q = (vUv - 0.5) * vec2(1.0, 0.8);
        c.rgb *= 1.0 - uVignette * smoothstep(0.28, 0.78, length(q));
      }
      gl_FragColor = c;
    }`,
};

export class TiltShift {
  readonly composer: EffectComposer;
  private h: ShaderPass;
  private v: ShaderPass;
  enabled = true;
  focus = 0.5;
  band = 0.14;
  amount = 1.6;

  constructor(private renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    // stencil is needed for the see-through car silhouettes; MSAA keeps edges clean
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4, stencilBuffer: true });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.h = new ShaderPass(TiltShiftShader);
    this.v = new ShaderPass(TiltShiftShader);
    this.v.uniforms.uVignette.value = 0.2;
    this.v.uniforms.uGrade.value = 1;
    this.composer.addPass(this.h);
    this.composer.addPass(this.v);
    this.composer.addPass(new OutputPass());
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
    const bw = w * pixelRatio, bh = h * pixelRatio;
    this.h.uniforms.uStep.value.set(1 / bw, 0);
    this.v.uniforms.uStep.value.set(0, 1 / bh);
  }

  render() {
    // keep the blur the same visual size on hi-dpi screens
    const amount = this.amount * this.renderer.getPixelRatio();
    for (const p of [this.h, this.v]) {
      p.uniforms.uFocus.value = this.focus;
      p.uniforms.uBand.value = this.band;
      p.uniforms.uAmount.value = amount;
    }
    this.composer.render();
  }
}
