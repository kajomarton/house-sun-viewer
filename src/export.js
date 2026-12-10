// Export the current model as GLB/glTF, e.g. for Blender or 3D printing.
// A temporary scene is built from the viewer's own meshes; world transforms are baked into cloned
// geometry, so the viewer is never modified. Units are metres (the glTF convention).
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';

const isUnder = (o, ancestor) => {
  for (let p = o; p; p = p.parent) if (p === ancestor) return true;
  return false;
};

export async function exportModel({ house, terrace, plot, format = 'glb', includeTerrace = true, includePlot = false }) {
  const scene = new THREE.Scene();
  const clones = [];

  const collect = (root, name, keep) => {
    const g = new THREE.Group();
    g.name = name;
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      // meshes only: no edge lines, sprites or helpers
      if (!o.isMesh || !keep(o)) return;
      const geo = o.geometry.clone().applyMatrix4(o.matrixWorld);
      clones.push(geo);
      const m = new THREE.Mesh(geo, o.material);
      m.name = o.name;
      g.add(m);
    });
    scene.add(g);
  };

  collect(house, 'house', (o) => includeTerrace || !isUnder(o, terrace));
  if (includePlot) {
    const arrow = plot.getObjectByName('northArrow');
    collect(plot, 'plot', (o) => !arrow || !isUnder(o, arrow));
  }

  const binary = format === 'glb';
  const result = await new GLTFExporter().parseAsync(scene, { binary });
  clones.forEach((g) => g.dispose());

  const blob = binary
    ? new Blob([result], { type: 'model/gltf-binary' })
    : new Blob([JSON.stringify(result)], { type: 'model/gltf+json' });
  const filename = ['dom-kanas', includeTerrace ? 'terrace' : 'no-terrace', includePlot ? 'plot' : null].filter(Boolean).join('_') + (binary ? '.glb' : '.gltf');

  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { filename, bytes: blob.size };
}
