import * as THREE from 'three';

const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

export function tintFor(looks, name) {
  const t = looks.tints[name]; if (!t) throw new Error(`no tint ${name}`);
  return { ...t, name, heart: lin(t.heart), tip: lin(t.tip) };
}

export function crystalNumbers(look, t, meta, over = {}) {
  const A = look.absorption, size = meta.height;
  const dist = A.distance * Math.pow(size / A.sizeRef, A.sizePower);
  return {
    a: [over.ior ?? t.ior ?? look.ior, over.frost ?? t.frost ?? 0, (over.glow ?? 1) * (t.glow ?? 1), (over.density ?? t.density ?? 1) / dist],
    b: [1 / size, (meta.seed * 7.31 + size * 3.7) % 50, over.milk ?? t.milk ?? 1, 0],
  };
}

export function toGeometry(grown, numbers, matrix) {
  const g = new THREE.BufferGeometry(), n = grown.positions.length / 3;
  g.setAttribute('position', new THREE.BufferAttribute(grown.positions.slice(), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(grown.normals.slice(), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(grown.uvs, 2));
  g.setAttribute('color', new THREE.BufferAttribute(grown.colors, 3));
  g.setAttribute('aSmooth', new THREE.BufferAttribute(grown.extras.smooth.slice(), 3));
  g.setAttribute('aData', new THREE.BufferAttribute(grown.extras.data, 4));
  g.setAttribute('aEdge', new THREE.BufferAttribute(grown.extras.edge, 3));
  const a = new Float32Array(n * 4), b = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { a.set(numbers.a, i * 4); b.set(numbers.b, i * 4); }
  g.setAttribute('aCrystal', new THREE.BufferAttribute(a, 4));
  g.setAttribute('aCrystal2', new THREE.BufferAttribute(b, 4));
  g.setIndex(new THREE.BufferAttribute(grown.indices, 1));
  if (matrix) {
    g.applyMatrix4(matrix);
    const nm = new THREE.Matrix3().getNormalMatrix(matrix); g.getAttribute('aSmooth').applyNormalMatrix(nm);
  }
  return g;
}

const glslMat3 = (columns) => `mat3( ${new THREE.Matrix3().set(...[0, 1, 2].flatMap((row) => columns.map((column) => column[row]))).invert().elements.map((x) => x.toFixed(7)).join(', ')} )`;
const ACES_IN = [[0.59719, 0.076, 0.0284], [0.35458, 0.90834, 0.13383], [0.04823, 0.01566, 0.83777]];
const ACES_OUT = [[1.60475, -0.10208, -0.00327], [-0.53108, 1.10813, -0.07276], [-0.07367, -0.00605, 1.07602]];
const COPY_LIGHT = /* glsl */`
vec3 cCopyLight( vec3 c ) {
	if ( uCopyDisplay < 0.5 ) return c;
	c = sRGBTransferEOTF( vec4( c, 1.0 ) ).rgb;
	#ifdef TONE_MAPPING
	vec3 y = clamp( ${glslMat3(ACES_OUT)} * c, 0.0, 0.995 );
	vec3 a = 1.0 - 0.983729 * y, b = 0.0245786 - 0.432951 * y, k = 0.000090537 + 0.238081 * y;
	c = ${glslMat3(ACES_IN)} * ( ( sqrt( b * b + 4.0 * a * k ) - b ) / ( 2.0 * a ) ) * 0.6 / toneMappingExposure;
	#endif
	return max( c, 0.0 );
}
`;

const VERT_PARS = /* glsl */`
attribute vec3 color;
attribute vec3 aSmooth;
attribute vec4 aData;
attribute vec3 aEdge;
attribute vec4 aCrystal;
attribute vec4 aCrystal2;
varying vec3 vCTint; varying vec3 vCSmooth; varying vec4 vCData; varying vec3 vCEdge; varying vec4 vCCrystal; varying vec3 vCObj; varying vec3 vCWorld; varying vec3 vCUv; varying float vCMilk;
`;
const VERT_MAIN = /* glsl */`
vCTint = color; vCData = aData; vCEdge = aEdge; vCCrystal = aCrystal;
#ifdef USE_INSTANCING
vCSmooth = normalize( normalMatrix * mat3( instanceMatrix ) * aSmooth );
vCWorld = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
#else
vCSmooth = normalize( normalMatrix * aSmooth );
vCWorld = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
#endif
vCObj = position * aCrystal2.x + aCrystal2.y;
vCUv = vec3( uv, aCrystal2.y ); vCMilk = aCrystal2.z;
`;
const FRAG_PARS = /* glsl */`
varying vec3 vCTint; varying vec3 vCSmooth; varying vec4 vCData; varying vec3 vCEdge; varying vec4 vCCrystal; varying vec3 vCObj; varying vec3 vCWorld; varying vec3 vCUv; varying float vCMilk;
uniform float uBend, uAbsorb, uFrostOn, uFrostRough, uFrostOpacity, uFrostNoise, uFrostFace, uFrostCrease, uFrostEdge, uGlow, uGlowPower, uDispersion, uBevel, uVeils, uVeilScale, uClay;
uniform float uInner, uInnerRough, uScatter, uRootDeep, uStreaks, uStreakScale, uBaseTint, uEdgeThin;
uniform float uCracks, uCrackScale, uCrackDepth, uSparkle, uSparkleScale, uSparkleDensity, uCraze, uCrazeScale, uMilk, uMilkScale, uSpecMax;
uniform vec3 uFrostColor, uGlowColor, uFacet; uniform float uGlowTint;
#ifdef CRYSTAL_COPY
uniform sampler2D uCopy; uniform float uCopyShare, uCopyBend, uCopyDisplay; uniform mat4 projectionMatrix;
#define cSkyShare ( 1.0 - uCopyShare )
${COPY_LIGHT}
#else
#define cSkyShare 1.0
#endif
float cHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float cNoise( vec3 x ) {
	vec3 i = floor( x ), f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
	return mix( mix( mix( cHash( i ), cHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( cHash( i + vec3( 0, 1, 0 ) ), cHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
		mix( mix( cHash( i + vec3( 0, 0, 1 ) ), cHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( cHash( i + vec3( 0, 1, 1 ) ), cHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
// thin wandering lines: where a smooth noise crosses its middle value
float cCrackLines( vec3 p ) {
	float a = 1.0 - abs( 2.0 * cNoise( p ) - 1.0 ), b = 1.0 - abs( 2.0 * cNoise( p * 2.3 + 5.0 ) - 1.0 );
	return max( pow( a, 14.0 ), 0.6 * pow( b, 18.0 ) );
}
// glitter: one tiny mirror in some cells of a grid, lit when it happens to throw the sun at the eye
float cGlitter( vec3 p, vec3 h, float density ) {
	vec3 i = floor( p ), f = fract( p ) - 0.5;
	float pick = step( 1.0 - density, cHash( i + 3.7 ) );
	vec3 n = normalize( vec3( cHash( i + 1.3 ), cHash( i + 5.9 ), cHash( i + 9.1 ) ) - 0.5 );
	vec3 o = ( vec3( cHash( i + 2.1 ), cHash( i + 4.3 ), cHash( i + 6.5 ) ) - 0.5 ) * 0.5;
	float spot = 1.0 - smoothstep( 0.03, 0.13, length( f - o ) );
	return pick * spot * pow( saturate( dot( n, h ) * 0.5 + 0.5 ), 5.0 );
}
`;
const FRAG_SURFACE = /* glsl */`
vec3 cTint = vCTint;
float cBevel = vCEdge.x, cCrease = vCEdge.y, cFaceR = vCEdge.z;
vec3 cVw = normalize( cameraPosition - vCWorld );
vec3 cFp = vCObj * uFrostNoise * vec3( 1.0, 0.4, 1.0 );                                           // frost lies in streaks along the points
float cN = cNoise( cFp ) * 0.45 + cNoise( cFp * 2.7 + 1.7 ) * 0.33 + cNoise( cFp * 7.3 + 4.1 ) * 0.22;
// frost: climbing from the root, gathering in the creases between points, lying in patches on some faces, rime on the chamfers
float cDrive = vCData.z * 1.15 + uFrostCrease * cCrease + uFrostFace * ( 0.25 + 0.75 * cFaceR ) + vCCrystal.y;
float cFrost = smoothstep( 0.4, 0.66, cDrive * ( 0.3 + 1.4 * cN ) );
cFrost = max( cFrost, cBevel * uFrostEdge * smoothstep( 0.3, 0.62, cN + 0.5 * cCrease + vCData.z + 0.15 * cFaceR ) );
float cVeil = smoothstep( 0.62, 0.9, cNoise( vCObj * uVeilScale * vec3( 1.0, 0.3, 1.0 ) + 7.0 ) ) * uVeils * ( 0.35 + 0.65 * vCData.y );
cFrost = clamp( uFrostOn * cFrost + cVeil, 0.0, 1.0 );
// cracks and crazing inside: two layers of fine lines, the deeper one sliding behind the nearer as the eye moves
vec3 cCp = vCObj * uCrackScale * vec3( 1.0, 0.45, 1.0 );
float cCrack = ( cCrackLines( cCp - cVw * uCrackDepth ) * 0.6 + cCrackLines( cCp * 0.7 - cVw * uCrackDepth * 2.6 + 3.3 ) * 0.4 ) * uCracks * ( 0.4 + 0.6 * cFaceR ) * ( 0.35 + 0.65 * vCMilk );
// milk: clouds inside the ice, thicker toward the heart
float cMilk = uMilk * vCMilk * smoothstep( 0.25, 0.8, cNoise( vCObj * uMilkScale * vec3( 1.7, 0.35, 1.7 ) - cVw * 0.3 ) * 0.6 + cNoise( vCObj * uMilkScale * vec3( 4.9, 1.0, 4.9 ) + 2.0 ) * 0.4 + 0.25 * vCData.y - 0.15 );
diffuseColor.rgb = mix( mix( vec3( 1.0 ), cTint, 0.6 * uAbsorb ), uFrostColor * mix( vec3( 1.0 ), cTint, 0.45 * uAbsorb ), cFrost );
if ( uClay > 0.5 ) { cFrost = 1.0; cCrack = 0.0; cMilk = 0.0; diffuseColor.rgb = vec3( 0.62 ); }
`;
const FRAG_ROUGH = /* glsl */`
roughnessFactor = mix( roughnessFactor, uFrostRough, cFrost );
`;
const FRAG_NORMAL = /* glsl */`
float cWrap = 0.5; vec3 cLw = vec3( 0.0, 1.0, 0.0 );
#if NUM_DIR_LIGHTS > 0
	cWrap = dot( normal, directionalLights[ 0 ].direction ) * 0.5 + 0.5;                          // how much this facet faces the sun
	cLw = inverseTransformDirection( directionalLights[ 0 ].direction, viewMatrix );
#endif
vec3 cFlatW = inverseTransformDirection( normal, viewMatrix );
{	// crazed faces: each face is broken into small irregular plates that tilt a little, so light comes off in pieces, not sheets
	vec3 cq = vCObj * uCrazeScale + cFaceR * 17.0; cq += ( cNoise( cq * 0.6 ) - 0.5 ) * 1.6;
	vec3 ci = floor( cq );
	vec3 cr = vec3( cHash( ci ), cHash( ci + 7.3 ), cHash( ci + 13.1 ) ) - 0.5;
	normal = normalize( normal + mat3( viewMatrix ) * cr * uCraze * ( 1.0 - cBevel ) * ( 1.0 - 0.7 * cFrost ) * ( 1.0 - uClay ) );
}
normal = normalize( mix( normal, normalize( vCSmooth ) * faceDirection, cBevel * uBevel ) );
`;
const FRAG_GLOW = /* glsl */`
{
	float cFacing = saturate( dot( normalize( vCSmooth ) * faceDirection, normalize( vViewPosition ) ) );          // brightest through the middle of a point
	vec3 cG = uGlowColor * mix( vec3( 1.0 ), cTint, uGlowTint ) * pow( max( vCData.y, 0.0 ), uGlowPower ) * pow( cFacing, 2.0 ) * ( 1.0 - 0.6 * cFrost );
	totalEmissiveRadiance += cG * uGlow * vCCrystal.z * ( 1.0 - uClay );
}
`;
const refr = (sample) => /* glsl */`
	vec3 cV = cVw;
	totalDiffuse = min( totalDiffuse, vec3( uSpecMax ) );                                          // a light placed inside the crystal must not blow its own frost out
	totalSpecular = min( totalSpecular, vec3( uSpecMax ) );                                        // a glint, not a searchlight: the host's bloom stays in charge
	vec3 cNw = inverseTransformDirection( normal, viewMatrix );
	float cThick = vCData.x;
	vec3 cT = vec3( 0.0 );
	for ( int i = 0; i < 3; i ++ ) {
		float cIor = max( material.ior + ( float( i ) - 1.0 ) * uDispersion * 0.012, 1.0001 );
		vec3 cDir = normalize( mix( - cV, refract( - cV, cNw, 1.0 / cIor ), uBend ) );
		${sample}
	}
	// growth streaks run the length of each point: bands of clearer and deeper ice
	float cStreak = cNoise( vec3( vCUv.x * uStreakScale, vCUv.y * 1.3, vCUv.z ) ) * 0.6 + cNoise( vec3( vCUv.x * uStreakScale * 2.7, vCUv.y * 2.1, vCUv.z + 3.0 ) ) * 0.4;
	float cDeep = ( 1.0 + uStreaks * ( cStreak - 0.5 ) * 2.0 ) * cThick * vCCrystal.w * uAbsorb * mix( uFacet.x, uFacet.y, cWrap ) * ( 1.0 + uRootDeep * max( pow( max( 1.0 - vCData.w, 0.0 ), 3.0 ), cCrease * 0.8 ) );
	cDeep *= mix( uEdgeThin, 1.0, saturate( dot( normalize( vCSmooth ) * faceDirection, normalize( vViewPosition ) ) ) );
	vec3 cAbs = pow( max( cTint, vec3( 0.002 ) ), vec3( cDeep + uBaseTint * uAbsorb ) );            // colour deepens with thickness
	#ifdef ENVMAP_TYPE_CUBE_UV
	{	// light held inside: the far walls of the crystal throwing the sky back, coloured by the way through
		vec3 cSm = inverseTransformDirection( normalize( vCSmooth ), viewMatrix );
		vec3 cBack = normalize( cFlatW * 0.35 - cSm * 1.0 + vec3( 0.0, 0.25, 0.0 ) );
		vec3 cIn = reflect( normalize( refract( - cV, cFlatW, 1.0 / 1.3 ) ), cBack );
		cT += textureCubeUV( envMap, envMapRotation * cIn, uInnerRough ).rgb * envMapIntensity * uInner * ( 0.25 + 0.75 * vCData.y ) * ( 1.0 - cFrost );
	}
	#endif
	vec3 cF = EnvironmentBRDF( cNw, cV, material.specularColor, material.specularF90, material.roughness );
	vec3 cTrans = ( 1.0 - cF ) * cT * cAbs * mix( vec3( 1.0 ), diffuseColor.rgb, cFrost );
	// body: thick ice is not perfectly clear, it scatters daylight in its own colour; milk clouds add to it
	float cScat = clamp( ( 1.0 - exp( - cDeep * uScatter ) ) * uAbsorb * 0.6 + cMilk, 0.0, 0.92 );
	vec3 cBody = pow( max( cTint, vec3( 0.002 ) ), vec3( 0.45 + 0.7 * ( 1.0 - cWrap ) + 0.5 * cCrease ) ) * ( 0.55 + 0.7 * cWrap );
	cTrans = mix( cTrans, ( 1.0 - cF ) * cBody, cScat );
`;
const AFTER = /* glsl */`
	{
		float cLit = 0.45 + 0.9 * cWrap;
		vec3 cH = normalize( cLw + cVw );
		vec3 cSp = vCObj * uSparkleScale;
		float cFw = length( fwidth( cSp ) );
		float cSpark = cGlitter( cSp, cH, uSparkleDensity ) * ( 1.0 - smoothstep( 0.5, 1.4, cFw ) )
			+ cGlitter( cSp * 0.31 + 11.0, cH, uSparkleDensity ) * ( 1.0 - smoothstep( 0.5, 1.4, cFw * 0.31 ) ) * 0.8
			+ cGlitter( cSp * 0.09 + 23.0, cH, uSparkleDensity ) * ( 1.0 - smoothstep( 0.5, 1.4, cFw * 0.09 ) ) * 0.5;
		totalDiffuse += ( mix( vec3( 1.0 ), cTint, 0.35 ) * uFacet.z * cWrap * cWrap * cWrap * ( 1.0 - cFrost )      // sun-side facets catch a pale sheen
			+ diffuseColor.rgb * mix( vec3( 1.0 ), cTint, 0.5 ) * cFrost * 0.42 * ( 1.0 - cWrap )                                                       // frost is snow: its shadow side still glows a little
			+ mix( vec3( 1.0 ), cTint, 0.25 ) * cCrack * cLit * ( 1.0 - cFrost )                                       // cracks catch the light as pale threads
			+ vec3( 1.0, 0.98, 0.95 ) * cSpark * uSparkle * ( 0.35 + 0.65 * max( cFrost, cBevel ) ) * ( 0.4 + cWrap ) ) * ( 1.0 - uClay );
	}
`;
const SAFE = /* glsl */`
	totalDiffuse = vec3( totalDiffuse.r >= 0.0 ? min( totalDiffuse.r, 16.0 ) : 0.0, totalDiffuse.g >= 0.0 ? min( totalDiffuse.g, 16.0 ) : 0.0, totalDiffuse.b >= 0.0 ? min( totalDiffuse.b, 16.0 ) : 0.0 );
	totalSpecular = vec3( totalSpecular.r >= 0.0 ? min( totalSpecular.r, uSpecMax ) : 0.0, totalSpecular.g >= 0.0 ? min( totalSpecular.g, uSpecMax ) : 0.0, totalSpecular.b >= 0.0 ? min( totalSpecular.b, uSpecMax ) : 0.0 );
	totalEmissiveRadiance = vec3( totalEmissiveRadiance.r >= 0.0 ? totalEmissiveRadiance.r : 0.0, totalEmissiveRadiance.g >= 0.0 ? totalEmissiveRadiance.g : 0.0, totalEmissiveRadiance.b >= 0.0 ? totalEmissiveRadiance.b : 0.0 );
`;
const FRAG_TRANSMISSION = /* glsl */`
{
	float cTr = ( 1.0 - cFrost * uFrostOpacity ) * ( 1.0 - uClay );
	#if defined( ENVMAP_TYPE_CUBE_UV ) || defined( CRYSTAL_COPY )
	${refr(`
		vec3 cS = vec3( 0.0 );
		#ifdef ENVMAP_TYPE_CUBE_UV
		cS = textureCubeUV( envMap, envMapRotation * cDir, material.roughness ).rgb * envMapIntensity * cSkyShare;
		#endif
		#ifdef CRYSTAL_COPY
		vec4 cAt = projectionMatrix * viewMatrix * vec4( vCWorld + cDir * cThick * uCopyBend, 1.0 );
		cS += cCopyLight( texture2D( uCopy, cAt.xy / cAt.w * 0.5 + 0.5 ).rgb ) * uCopyShare;
		#endif
		cT[ i ] = cS[ i ];`)}
	totalDiffuse = mix( totalDiffuse, cTrans, cTr );
	#endif
	${AFTER}
}
${SAFE}
`;

function uniformsFor(look, on) {
  const v = (x) => ({ value: x });
  return {
    uBend: v(on('refraction') ? look.refraction.thickness : 0),
    uAbsorb: v(on('absorption') ? 1 : 0),
    uScatter: v(look.absorption.scatter), uBaseTint: v(look.absorption.baseTint), uRootDeep: v(look.absorption.rootDeep), uEdgeThin: v(look.absorption.edge),
    uFrostOn: v(on('frost') ? 1 : 0),
    uFrostRough: v(look.frost.roughness), uFrostOpacity: v(look.frost.opacity), uFrostNoise: v(look.frost.noise), uFrostColor: v(new THREE.Color(look.frost.color)),
    uFrostFace: v(look.frost.face), uFrostCrease: v(look.frost.crease), uFrostEdge: v(on('bevel') ? look.bevel.frost : 0),
    uGlow: v(on('glow') ? look.glow.strength : 0), uGlowPower: v(look.glow.heartPower), uGlowColor: v(new THREE.Color(look.glow.color)), uGlowTint: v(look.glow.tint ?? 0.5),
    uDispersion: v(on('dispersion') ? look.dispersion.strength : 0),
    uBevel: v(on('bevel') ? look.bevel.round : 0),
    uVeils: v(on('veils') ? look.veils.strength : 0), uVeilScale: v(look.veils.scale),
    uStreaks: v(on('veils') ? look.veils.streaks : 0), uStreakScale: v(look.veils.streakScale),
    uFacet: v(on('facets') ? new THREE.Vector3(look.facets.deep, look.facets.pale, look.facets.sheen) : new THREE.Vector3(1, 1, 0)),
    uInner: v(on('inner') ? look.inner.strength : 0), uInnerRough: v(look.inner.roughness),
    uCracks: v(on('cracks') ? look.cracks.strength : 0), uCrackScale: v(look.cracks.scale), uCrackDepth: v(look.cracks.depth),
    uSparkle: v(on('sparkle') ? look.sparkle.strength : 0), uSparkleScale: v(look.sparkle.scale), uSparkleDensity: v(look.sparkle.density),
    uCraze: v(on('craze') ? look.craze.strength : 0), uCrazeScale: v(look.craze.scale),
    uMilk: v(on('milk') ? look.milk.strength : 0), uMilkScale: v(look.milk.scale),
    uSpecMax: v(look.specularMax ?? 6),
    uClay: v(0),
  };
}

const copyUniforms = (look, copy) => ({ uCopy: copy.texture, uCopyDisplay: copy.display, uCopyShare: { value: look.copy.share }, uCopyBend: { value: look.copy.bend } });

export function makeCrystalMaterial(look, opts = {}) {
  const copy = !!opts.copy && !opts.clay;
  const on = (p) => look[p].on !== false && !(opts.off || []).includes(p) && (!opts.only || opts.only.includes(p));
  const uniforms = { ...uniformsFor(look, on), ...(copy && copyUniforms(look, opts.copy)) };
  if (opts.clay) uniforms.uClay.value = 1;
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: look.roughness, metalness: 0, ior: look.ior, thickness: 1,
    specularIntensity: opts.clay ? 0.2 : look.specular, envMapIntensity: look.envIntensity,
    ...(copy && { transparent: true, depthWrite: true, blending: THREE.NoBlending }),
  });
  m.userData.uniforms = uniforms;
  m.userData.crystal = true;
  m.defines = { ...m.defines, CRYSTAL: '', ...(copy && { CRYSTAL_COPY: '' }) };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${VERT_PARS}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_SURFACE)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${FRAG_ROUGH}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>\n${FRAG_NORMAL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAG_GLOW}`)
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.ior = ior;', 'material.ior = vCCrystal.x;'))
      .replace('#include <transmission_fragment>', FRAG_TRANSMISSION);
  };
  m.customProgramCacheKey = () => `crystal${copy ? '-copy' : ''}`;
  return m;
}

export function makeShadowMaterial(look) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.userData.crystal = true; m.defines = { CRYSTAL: '' };
  const density = { value: look.shadowDensity ?? 0.5 };
  m.onBeforeCompile = (s) => {
    s.uniforms.uDensity = density;
    s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float uDensity;\nvoid main() {\n vec2 cP = mod( floor( gl_FragCoord.xy ), 3.0 ); if ( mod( ( cP.x + cP.y * 3.0 ) * 4.0, 9.0 ) >= uDensity * 9.0 - 0.5 ) discard; // any 3x3 box filter of this is constant');
  };
  return m;
}
