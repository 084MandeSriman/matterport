import * as THREE from 'three';

// Structural groups in appartement.glb. Exclude furniture, doors and trim.
const walls = new Set([
  1037, 1038, 1039, 1041, 1043, 1048, 1050, 1553, 1583, 2114,
  2994, 4090, 4091, 4092, 4093, 4094, 4096, 5611
]);

// Intersect the wall faces with the horizontal plan cut. Pair only the
// overlapping portions of parallel faces, leaving door openings clear.
export function wallSections(meshes, height) {
  const sections = [];
  for (const mesh of meshes) {
    let node = mesh;
    while (node && node.userData.sourceHandle == null) node = node.parent;
    if (!walls.has(node?.userData.sourceHandle)) continue;
    const { index, attributes: { position } } = mesh.geometry;
    const count = index ? index.count : position.count;
    const edges = [[], []];
    const triangle = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < count; i += 3) {
      triangle.forEach((v, j) => v.fromBufferAttribute(position,
        index ? index.getX(i + j) : i + j).applyMatrix4(mesh.matrixWorld));
      const hits = [];
      triangle.forEach((v, j) => {
        const w = triangle[(j + 1) % 3];
        if ((v.y > height) !== (w.y > height)) {
          hits.push(v.clone().lerp(w, (height - v.y) / (w.y - v.y)));
        }
      });
      if (hits.length !== 2) continue;
      const [a, b] = hits;
      const horizontal = Math.abs(a.z - b.z) < 0.002;
      if (!horizontal && Math.abs(a.x - b.x) > 0.002) continue;
      const axis = horizontal ? 'x' : 'z';
      edges[horizontal ? 0 : 1].push({
        offset: horizontal ? a.z : a.x,
        start: Math.min(a[axis], b[axis]), end: Math.max(a[axis], b[axis])
      });
    }
    edges.forEach((lines, vertical) => {
      for (const a of lines) for (const b of lines) {
        const thickness = b.offset - a.offset;
        if (thickness < 0.08 || thickness > 0.26) continue;
        const lo = Math.max(a.start, b.start), hi = Math.min(a.end, b.end);
        if (hi <= lo) continue;
        sections.push(vertical ? [a.offset, lo, b.offset, hi] : [lo, a.offset, hi, b.offset]);
      }
    });
  }
  return sections;
}

export function buildPlanWalls(meshes, cut, terrace = false) {
  const group = new THREE.Group();
  const sections = wallSections(meshes, cut);
  if (terrace) {
    // These returns span separate GLB primitives, so the two faces cannot
    // be paired within a single mesh. Leave the stair exit open on the right.
    sections.push(
      [0.06, -16.07, 7.07, -15.92],
      [2.00, -11.42, 2.22, -10.05],
      [2.22, -11.42, 2.45, -10.05],
      [2.22, -9.08, 2.45, -5.48],
      [0.06, -11.65, 0.29, -5.48],
      [0.06, -11.65, 2.45, -11.42],
      [0.06, -5.63, 2.45, -5.48],
      [0.06, -1.13, 0.29, -0.52],
      [0.29, -0.68, 5.14, -0.52],
      [5.01, -1.21, 5.14, -0.68],
      [5.01, -1.21, 7.07, -0.98]
    );
  }
  // Batch the shadow and the white caps into two draws for the whole level.
  function layer(pad, color, opacity, order) {
    const vertices = [];
    for (const [left, top, right, bottom] of sections) {
      const x = left - pad, z = top - pad, X = right + pad, Z = bottom + pad;
      vertices.push(x,0,z, x,0,Z, X,0,Z, x,0,z, X,0,Z, X,0,z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    const material = new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, toneMapped: false, depthWrite: false, depthTest: false
    });
    const layerMesh = new THREE.Mesh(geometry, material);
    layerMesh.renderOrder = order;
    group.add(layerMesh);
  }
  layer(0.045, 0x263140, 0.38, 20);
  layer(0.008, 0xfffefa, 1, 21);
  group.position.y = cut - 0.01;
  return group;
}
