import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { createMaterials, buildHouse } from './house.js';
import { buildPlot } from './terrain.js';
import { sunPosition, dateForMonth, currentMonth, formatLocal, zonedToInstant } from './sun.js';

const MONTHS = ['január', 'február', 'marec', 'apríl', 'máj', 'jún', 'júl', 'august', 'september', 'október', 'november', 'december'];

const LOOK = {
  off: { exposure: 1.0, hemi: 1.6, ambient: 0.6, fill: 1.1, sky: '#dfe7ee' },
  on: { exposure: 0.9, hemi: 0.55, ambient: 0.12, fill: 0, sky: '#27313d', sunNight: '#161c24' },
};

const $ = (id) => document.getElementById(id);
const status = $('status');

async function load(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

async function main() {
  const [house, terrain] = await Promise.all([load('data/house.json'), load('data/terrain.json')]);
  const site = house.site;
  // Optional ?now=YYYY-MM-DDTHH:MM (site local time) to pin the clock, e.g. for checking shadows
  const pinned = new URLSearchParams(location.search).get('now');
  const m = pinned?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  const now = () => (m ? zonedToInstant({ year: +m[1], month: +m[2], day: +m[3], hour: +m[4], minute: +m[5] }, site.timezone) : new Date());

  // --- renderer / scene / camera
  const container = $('viewport');
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);

  // --- model: house and plot in one root, so they always move together
  const root = new THREE.Group();
  scene.add(root);
  const mats = createMaterials(house.house.materials);
  const { group: houseGroup, box: houseBox } = buildHouse(house, mats);
  root.add(houseGroup);
  const plot = buildPlot(terrain, site);
  root.add(plot.group);

  // shadow catcher for "house only" mode
  const catcher = new THREE.Mesh(new THREE.CircleGeometry(40, 64), new THREE.ShadowMaterial({ opacity: 0.35 }));
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.copy(houseBox.getCenter(new THREE.Vector3())).setY(-0.06);
  catcher.receiveShadow = true;
  root.add(catcher);

  const houseCenter = houseBox.getCenter(new THREE.Vector3());
  const plotBox = new THREE.Box3().setFromObject(plot.group);

  // --- lights
  const hemi = new THREE.HemisphereLight('#eef3f8', '#6b6256', 1);
  const ambient = new THREE.AmbientLight('#ffffff', 0.5);
  const fillA = new THREE.DirectionalLight('#ffffff', 1);
  const fillB = new THREE.DirectionalLight('#ffffff', 0.5);
  fillA.position.set(-30, 40, 40).add(houseCenter);
  fillB.position.set(40, 25, -30).add(houseCenter);
  fillA.target.position.copy(houseCenter); fillB.target.position.copy(houseCenter);
  scene.add(hemi, ambient, fillA, fillB, fillA.target, fillB.target);

  const sun = new THREE.DirectionalLight('#fff4e0', 3.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  sun.shadow.bias = -0.0002;
  sun.shadow.normalBias = 0.04;
  sun.visible = false;
  scene.add(sun, sun.target);

  // sun disc, halo and a ray towards the house
  const sunGroup = new THREE.Group();
  const disc = new THREE.Mesh(new THREE.SphereGeometry(2.2, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffd27a', toneMapped: false }));
  sunGroup.add(disc);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloTexture(), color: '#ffcf70', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  halo.scale.set(22, 22, 1);
  sunGroup.add(halo);
  const rayGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]);
  const ray = new THREE.Line(rayGeo, new THREE.LineDashedMaterial({ color: '#ffc561', dashSize: 1.5, gapSize: 1, toneMapped: false }));
  const arrow = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 6, 0xffc561, 1.6, 0.9);
  arrow.line.material.toneMapped = false; arrow.cone.material.toneMapped = false;
  sunGroup.visible = false;
  scene.add(sunGroup, ray, arrow);
  ray.visible = arrow.visible = false;

  // --- controls: full orbit (also from below), zoom, pan
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.minPolarAngle = 0;
  controls.maxPolarAngle = Math.PI;
  controls.screenSpacePanning = true;
  controls.minDistance = 3;
  controls.maxDistance = 400;

  function resetView() {
    // start framed on the house, seen from the terrace side (plan +y) and slightly from the left
    const size = houseBox.getSize(new THREE.Vector3()).length();
    const dir = new THREE.Vector3(-0.35, 0.45, 1).normalize();
    controls.target.copy(houseCenter);
    camera.position.copy(houseCenter).addScaledVector(dir, size * 1.25);
    controls.update();
  }
  resetView();

  // keyboard pan: arrows / WASD (ignored while a form control has focus)
  const keys = { ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0], ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1] };
  window.addEventListener('keydown', (e) => {
    const k = keys[e.code];
    if (!k || e.target.closest?.('input, button, select, textarea')) return;
    e.preventDefault();
    const step = camera.position.distanceTo(controls.target) * 0.04;
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    const d = right.multiplyScalar(k[0] * step).add(up.multiplyScalar(k[1] * step));
    camera.position.add(d);
    controls.target.add(d);
  });

  // --- state + UI
  const state = { mode: 'house', sunOn: false, month: currentMonth(now(), site.timezone) };
  const monthInput = $('month');
  monthInput.value = state.month;

  function applyMode() {
    plot.group.visible = state.mode === 'plot';
    catcher.visible = state.mode === 'house';
    updateSun();
  }

  function updateSun() {
    const L = state.sunOn ? LOOK.on : LOOK.off;
    renderer.toneMappingExposure = L.exposure;
    hemi.intensity = L.hemi;
    ambient.intensity = L.ambient;
    fillA.intensity = L.fill;
    fillB.intensity = L.fill * 0.5;
    $('sun-controls').hidden = !state.sunOn;
    $('month-label').textContent = MONTHS[state.month - 1];
    monthInput.setAttribute('aria-valuetext', MONTHS[state.month - 1]);

    if (!state.sunOn) {
      scene.background = new THREE.Color(L.sky);
      sun.visible = sunGroup.visible = ray.visible = arrow.visible = false;
      return;
    }
    const date = dateForMonth(state.month, now(), site.timezone);
    const p = sunPosition(date, site);
    const above = p.altitudeDeg > 0;
    scene.background = new THREE.Color(above ? L.sky : L.sunNight);
    const fmt = (v) => v.toLocaleString('sk-SK', { maximumFractionDigits: 0 });
    $('sun-info').textContent = above
      ? `${formatLocal(date, site.timezone)} · výška slnka ${fmt(p.altitudeDeg)}°, azimut ${fmt(p.azimuthDeg)}°`
      : `${formatLocal(date, site.timezone)} · slnko je pod obzorom (${fmt(p.altitudeDeg)}°)`;

    sun.visible = sunGroup.visible = ray.visible = arrow.visible = above;
    if (!above) return;

    const plotMode = state.mode === 'plot';
    const center = plotMode ? plotBox.getCenter(new THREE.Vector3()) : houseCenter;
    const radius = plotMode ? plotBox.getSize(new THREE.Vector3()).length() / 2 + 2 : 22;
    sun.position.copy(center).addScaledVector(p.dir, radius * 2);
    sun.target.position.copy(center);
    const cam = sun.shadow.camera;
    cam.left = cam.bottom = -radius; cam.right = cam.top = radius;
    cam.near = 0.5; cam.far = radius * 4;
    cam.updateProjectionMatrix();
    // warmer, weaker light close to the horizon
    const t = THREE.MathUtils.smoothstep(p.altitudeDeg, 0, 25);
    sun.color.set('#ffb36b').lerp(new THREE.Color('#fff4e0'), t);
    sun.intensity = 1.2 + 2.0 * t;

    const dist = Math.max(120, radius * 3);
    sunGroup.position.copy(houseCenter).addScaledVector(p.dir, dist);
    halo.material.opacity = 0.5 + 0.5 * t;
    rayGeo.setFromPoints([sunGroup.position.clone(), houseCenter.clone()]);
    ray.computeLineDistances();
    const tip = houseCenter.clone().addScaledVector(p.dir, 8);
    arrow.position.copy(tip);
    arrow.setDirection(p.dir.clone().negate());
  }

  document.querySelectorAll('input[name="mode"]').forEach((r) => r.addEventListener('change', (e) => { state.mode = e.target.value; applyMode(); }));
  $('sun-toggle').addEventListener('change', (e) => { state.sunOn = e.target.checked; updateSun(); });
  monthInput.addEventListener('input', () => { state.month = Number(monthInput.value); updateSun(); });
  $('month-now').addEventListener('click', () => {
    state.month = currentMonth(now(), site.timezone);
    monthInput.value = state.month;
    updateSun();
  });
  $('reset-view').addEventListener('click', resetView);
  $('panel-toggle').addEventListener('click', () => {
    const open = document.body.classList.toggle('panel-open');
    $('panel-toggle').setAttribute('aria-expanded', String(open));
  });
  setInterval(() => state.sunOn && updateSun(), 60_000); // keep "now" current

  applyMode();

  // --- resize + render loop
  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(container);
  resize();

  renderer.setAnimationLoop(() => {
    controls.update();
    renderer.render(scene, camera);
  });
  status.textContent = '';

  // handy for debugging and automated checks
  window.__app = { scene, camera, controls, state, updateSun, applyMode };
}

function haloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

main().catch((err) => {
  console.error(err);
  status.textContent = `Chyba pri načítaní: ${err.message}`;
});
