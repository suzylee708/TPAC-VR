// Venue "render" look on hover, ported from Unity's TPAC/Clay Render shader + TPAC_VenueRender (11/29).
// Each venue blends from white clay (0) to its baked look (1) over its fade time.
//   render = albedo (1 - metal) x (baked light x tint x exposure + night ambient) + emission
//   baked light = lightmap (TEXCOORD_1) or, for small pieces, the probe light in COLOR_0 (x 4)
//   people: clothes colour baked per vertex in COLOR_1; LED screens: image on TEXCOORD_0
//   "calibrated" surfaces: reference colour x shade from their baked light (relief / sheen / highlights not ported)
//   then the same highlight roll-off as Unity (per channel, or hue-preserving per venue)
// Not ported: venue reflection probes (specular), triplanar bitmaps (their average colour is used), normal maps.
import * as THREE from 'three';

const blends = {};            // venue -> { value, target, fade }
export function venueBlend(venue) {
  return blends[venue] || (blends[venue] = { value: 0, target: 0, fade: 0.3 });
}
export function setVenueTarget(venue) {
  for (const [k, b] of Object.entries(blends)) b.target = k === venue ? 1 : 0;
}
// smoothstep blend, as TPAC_VenueRender (MoveTowards then SmoothStep)
export function updateVenueBlends(dt) {
  for (const b of Object.values(blends)) {
    b.raw = b.raw ?? 0;
    b.raw = b.target > b.raw ? Math.min(b.target, b.raw + dt / b.fade) : Math.max(b.target, b.raw - dt / b.fade);
    b.value = b.raw * b.raw * (3 - 2 * b.raw);
  }
}
export const blendValue = (venue) => (blends[venue] ? blends[venue].value : 0);

export async function loadRender(base, V) {
  let R;
  try { R = await fetch(base + 'render.json' + V).then((r) => (r.ok ? r.json() : null)); } catch { R = null; }
  if (!R) return null;
  const loader = new THREE.TextureLoader();
  const tex = (file, srgb) => {
    const t = loader.load(base + file + V);
    t.flipY = false;                                   // glTF uv convention (exported that way)
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 4;
    return t;
  };
  R.lmTex = R.lightmaps.map((l) => tex(l.file, false));
  R.screenTex = {};
  for (const m of R.mats) if (m.screen && !R.screenTex[m.screen]) R.screenTex[m.screen] = tex(m.screen, true);
  for (const [v, p] of Object.entries(R.venues)) venueBlend(v).fade = Math.max(0.05, p.fade || 0.3);
  return R;
}

const V3 = (a, d = [0, 0, 0]) => new THREE.Vector3(...(a || d));

export function makeRenderMaterial(R, k, clayBase) {
  const d = R.mats[k], v = R.venues[d.venue] || { exposure: 1, tint: [1, 1, 1], ambient: 0.25, minAlbedo: 0, hueTone: 0 };
  const m = clayBase.clone();
  m.name = 'R' + k;
  const boxes = d.altBoxes || [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const U = {
    uBlend: venueBlend(d.venue),
    uLM: { value: d.lm >= 0 ? R.lmTex[d.lm] : null }, uRange: { value: d.lm >= 0 ? R.lightmaps[d.lm].range : 1 },
    uUseLM: { value: d.lm >= 0 && !d.vlight ? 1 : 0 },
    uColor: { value: V3(d.color) }, uEmission: { value: V3(d.emission) }, uMetal: { value: d.metal || 0 },
    uTexColor: { value: V3(d.texColor) }, uHasTex: { value: d.texColor ? 1 : 0 },
    uExposure: { value: v.exposure }, uTint: { value: V3(v.tint, [1, 1, 1]) }, uAmbient: { value: v.ambient },
    uMinAlbedo: { value: v.minAlbedo || 0 }, uHue: { value: v.hueTone || 0 }, uMinY: { value: d.minY ?? -100000 },
    uCal: { value: d.calibrated ? 1 : 0 }, uLmRef: { value: d.lmRef ?? 1 }, uContrast: { value: d.lightContrast || 0 },
    uAlt: { value: V3(d.alt) }, uHasAlt: { value: d.alt ? 1 : 0 },
    uB0a: { value: V3(boxes[0]) }, uB0b: { value: V3(boxes[1]) }, uB1a: { value: V3(boxes[2]) }, uB1b: { value: V3(boxes[3]) },
    uScreen: { value: d.screen ? R.screenTex[d.screen] : null }, uScreenGain: { value: d.screenGain || 0 }, uScreenAlb: { value: d.screenAlbedo || 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec2 uv1; attribute vec4 color; attribute vec4 color_1;
varying vec2 vR_uv0; varying vec2 vR_uv1; varying vec4 vR_c0; varying vec4 vR_c1; varying vec3 vR_pos; varying vec3 vR_n;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vR_uv0 = uv; vR_uv1 = uv1; vR_c0 = color; vR_c1 = color_1; vR_pos = position; vR_n = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uBlend, uRange, uUseLM, uMetal, uHasTex, uExposure, uAmbient, uMinAlbedo, uHue, uMinY, uCal, uLmRef, uContrast, uHasAlt, uScreenGain, uScreenAlb;
uniform vec3 uColor, uEmission, uTexColor, uTint, uAlt, uB0a, uB0b, uB1a, uB1b;
uniform sampler2D uLM, uScreen;
varying vec2 vR_uv0; varying vec2 vR_uv1; varying vec4 vR_c0; varying vec4 vR_c1; varying vec3 vR_pos; varying vec3 vR_n;`)
      .replace('#include <opaque_fragment>', `
{
  // model frame (GLB) -> Unity model frame: x mirrored
  vec3 Pu = vec3(-vR_pos.x, vR_pos.y, vR_pos.z);
  vec3 nU = normalize(vec3(-vR_n.x, vR_n.y, vR_n.z)) * (gl_FrontFacing ? 1.0 : -1.0);
  float b = vR_c0.a > 0.5 ? uBlend : 0.0;   // above the renderer's _RenderMinY (object space), set per vertex at export
  if (b > 0.001) {
    vec3 lm = uUseLM > 0.5 ? pow(texture2D(uLM, vR_uv1).rgb, vec3(2.2)) * uRange : vR_c0.rgb * 4.0;
    float amb = uAmbient * (0.2 + 0.8 * clamp(dot(nU, normalize(vec3(0.45, 0.8, 0.4))), 0.0, 1.0));
    vec3 alb = max(uColor, vec3(uMinAlbedo));
    if (uHasTex > 0.5) alb = uTexColor;
    if (uScreenAlb > 0.0) alb = texture2D(uScreen, vR_uv0).rgb * uScreenAlb;
    if (vR_c1.a > 0.5) alb = vR_c1.rgb;
    vec3 rnd = alb * (1.0 - uMetal) * (lm * uTint * uExposure + amb) + uEmission;
    if (uCal > 0.5) {
      float lmL = dot(lm, vec3(0.2126, 0.7152, 0.0722));
      float shade = uLmRef > 0.02 ? clamp(lmL / uLmRef, 0.35, 1.6) : 1.0;
      shade = mix(1.0, shade, 0.75);
      if (uContrast > 0.0 && uLmRef > 0.02) shade = clamp(pow(max(lmL / uLmRef, 1e-3), uContrast), 0.6, 2.2);
      vec3 baseCol = uColor;
      if (uHasAlt > 0.5) {
        bool in0 = all(greaterThanEqual(Pu, uB0a)) && all(lessThanEqual(Pu, uB0b));
        bool in1 = all(greaterThanEqual(Pu, uB1a)) && all(lessThanEqual(Pu, uB1b));
        if (in0 || in1) baseCol = uAlt;
      }
      rnd = baseCol * shade + uEmission;
    }
    if (uScreenGain > 0.0) rnd += texture2D(uScreen, vR_uv0).rgb * uScreenGain;
    if (uHue > 0.5) {
      float lum = dot(rnd, vec3(0.2126, 0.7152, 0.0722));
      float o = max(lum - 0.75, 0.0);
      float lt = min(lum, 0.75) + o / (1.0 + o * 4.0);
      rnd *= lum > 1e-4 ? lt / lum : 1.0;
      float mx = max(rnd.r, max(rnd.g, rnd.b));
      rnd = mx > 1.0 ? mix(rnd / mx, vec3(1.0), clamp((mx - 1.0) * 0.25, 0.0, 1.0)) : rnd;
    } else {
      vec3 over = max(rnd - 0.75, 0.0);
      rnd = min(rnd, vec3(0.75)) + over / (1.0 + over * 4.0);
    }
    outgoingLight = mix(outgoingLight, rnd, b);
  }
}
#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'tpac-venue-render';
  return m;
}
