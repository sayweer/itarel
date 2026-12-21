import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { LuminosityHighPassShader } from "three/addons/shaders/LuminosityHighPassShader.js";

/*
  Geniş ekranın ışıması (bloom). Sahne çok örnekli, yarı kayan noktalı bir hedefe çizilir; eşiği aşan
  parlaklık yarı çözünürlükte ayrılıp beş kademede bulanıklaştırılır, son geçişte sahneyle toplanıp
  ton eşlemesinden geçerek ekrana yazılır. Kademeler ve katsayılar three.js'in UnrealBloomPass'iyle
  aynıdır. Ondan farkı, ışımayı çok örnekli hedefe geri yazmamasıdır: o geri yazma ile ardından gelen
  ikinci çözümleme, karenin en pahalı adımıydı.
*/
const KERNELS = [6, 10, 14, 18, 22];
const FACTORS = [1, 0.8, 0.6, 0.4, 0.2];
const RADIUS = 0.45;
const VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const flat = { depthTest: false, depthWrite: false } as const;

/** Ayrılabilir Gauss bulanıklığı: komşu iki örnek tek doğrusal okumada birleşir. */
function blurMaterial(radius: number) {
  const sigma = radius / 3;
  const coef = Array.from({ length: radius }, (_, i) => (0.39894 * Math.exp((-0.5 * i * i) / (sigma * sigma))) / sigma);
  const offsets: number[] = [];
  const weights: number[] = [];
  for (let i = 1; i < radius; i += 2) {
    const a = coef[i]!;
    const b = coef[i + 1] ?? 0;
    offsets.push((i * a + (i + 1) * b) / (a + b));
    weights.push(a + b);
  }
  return new THREE.ShaderMaterial({
    ...flat,
    defines: { PAIRS: offsets.length },
    uniforms: { tMap: { value: null }, uStep: { value: new THREE.Vector2() }, uCenter: { value: coef[0] }, uOffsets: { value: offsets }, uWeights: { value: weights } },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uStep; uniform float uCenter; uniform float uOffsets[PAIRS]; uniform float uWeights[PAIRS];
      void main(){
        vec3 sum = texture2D(tMap, vUv).rgb * uCenter;
        for (int i = 0; i < PAIRS; i++) {
          vec2 d = uStep * uOffsets[i];
          sum += (texture2D(tMap, vUv + d).rgb + texture2D(tMap, vUv - d).rgb) * uWeights[i];
        }
        gl_FragColor = vec4(sum, 1.0);
      }`,
  });
}

export function createGlow(renderer: THREE.WebGLRenderer) {
  const soft = { type: THREE.HalfFloatType, depthBuffer: false } as const;
  /** Sahnenin çizildiği hedef. */
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const bright = new THREE.WebGLRenderTarget(1, 1, soft);
  const across = KERNELS.map(() => new THREE.WebGLRenderTarget(1, 1, soft));
  const down = KERNELS.map(() => new THREE.WebGLRenderTarget(1, 1, soft));
  const sum = new THREE.WebGLRenderTarget(1, 1, soft);

  const pick = new THREE.ShaderMaterial({ ...flat, uniforms: THREE.UniformsUtils.clone(LuminosityHighPassShader.uniforms), vertexShader: LuminosityHighPassShader.vertexShader, fragmentShader: LuminosityHighPassShader.fragmentShader });
  pick.uniforms.smoothWidth!.value = 0.01;
  const blurs = KERNELS.map(blurMaterial);
  const mix = new THREE.ShaderMaterial({
    ...flat,
    uniforms: { tBlur: { value: down.map((t) => t.texture) }, uFactors: { value: FACTORS.map((f) => f + (1.2 - 2 * f) * RADIUS) }, uStrength: { value: 0 } },
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tBlur[5]; uniform float uFactors[5]; uniform float uStrength;
      void main(){
        vec3 c = uFactors[0] * texture2D(tBlur[0], vUv).rgb + uFactors[1] * texture2D(tBlur[1], vUv).rgb + uFactors[2] * texture2D(tBlur[2], vUv).rgb
          + uFactors[3] * texture2D(tBlur[3], vUv).rgb + uFactors[4] * texture2D(tBlur[4], vUv).rgb;
        gl_FragColor = vec4(3.0 * uStrength * c, 1.0);
      }`,
  });
  const out = new THREE.ShaderMaterial({
    ...flat,
    uniforms: { tScene: { value: target.texture }, tGlow: { value: sum.texture } },
    // Koyu, geniş geçişler 8 bitte bantlanmasın.
    dithering: true,
    vertexShader: VERT,
    fragmentShader: /* glsl */ `
      varying vec2 vUv; uniform sampler2D tScene; uniform sampler2D tGlow;
      #include <common>
      #include <dithering_pars_fragment>
      void main(){
        gl_FragColor = vec4(texture2D(tScene, vUv).rgb + texture2D(tGlow, vUv).rgb, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <dithering_fragment>
      }`,
  });
  const quad = new FullScreenQuad();
  const draw = (material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => {
    quad.material = material;
    renderer.setRenderTarget(to);
    quad.render(renderer);
  };

  return {
    target,
    /** Çizim tamponunun piksel boyutu. */
    setSize(width: number, height: number) {
      target.setSize(width, height);
      let w = Math.round(width / 2);
      let h = Math.round(height / 2);
      bright.setSize(w, h);
      sum.setSize(w, h);
      KERNELS.forEach((_, i) => {
        across[i]!.setSize(w, h);
        down[i]!.setSize(w, h);
        w = Math.round(w / 2);
        h = Math.round(h / 2);
      });
    },
    render(scene: THREE.Scene, camera: THREE.Camera, strength: number, threshold: number) {
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      pick.uniforms.tDiffuse!.value = target.texture;
      pick.uniforms.luminosityThreshold!.value = threshold;
      draw(pick, bright);
      let from = bright;
      blurs.forEach((blur, i) => {
        const a = across[i]!;
        const d = down[i]!;
        blur.uniforms.tMap!.value = from.texture;
        blur.uniforms.uStep!.value.set(1 / a.width, 0);
        draw(blur, a);
        blur.uniforms.tMap!.value = a.texture;
        blur.uniforms.uStep!.value.set(0, 1 / a.height);
        draw(blur, d);
        from = d;
      });
      mix.uniforms.uStrength!.value = strength;
      draw(mix, sum);
      draw(out, null);
    },
    dispose() {
      [target, bright, sum, ...across, ...down].forEach((t) => t.dispose());
      [pick, mix, out, ...blurs].forEach((m) => m.dispose());
      quad.dispose();
    },
  };
}
