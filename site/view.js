// Copyright (C) 2026 WOODWERD LLC. SPDX-License-Identifier: AGPL-3.0-only
//
// The 3D preview: the bin, with the tools shown sitting in it. Several tools can be picked and dragged.

import * as THREE from './vendor/three.module.js';
import { OrbitControls } from './vendor/OrbitControls.js';

const BIN_COLOR = new THREE.Color(0xc99a50);
const FLOOR_COLOR = new THREE.Color(0x7a5522);
const TOOL_COLOR = 0x5f87b8;
const OTHER_TOOL_COLOR = 0x9aa3ad; // the tools that aren't picked
const DRAG_START = 0.5; // mm, a smaller move is a tap
const DIRECTIONS = { top: [0, -0.001, 1], side: [1, -0.25, 0.12], angle: [0.62, -0.62, 0.95] };
const FILL = 0.84; // how much of the frame the bin takes up

/** Triangles for three.js, with pocket floors darker so the cut reads at a glance. */
function binGeometry({ vertices, triangles }, topHeight) {
  const count = triangles.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    positions.set(vertices.subarray(triangles[i] * 3, triangles[i] * 3 + 3), i * 3);
  }
  for (let start = 0; start < count * 3; start += 9) {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = positions.subarray(start, start + 9);
    const facesUp = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) > 1e-4;
    const isBelowTop = Math.max(az, bz, cz) < topHeight - 1.1; // the chamfer keeps the top color
    const color = facesUp && isBelowTop ? FLOOR_COLOR : BIN_COLOR;
    for (let corner = 0; corner < 3; corner++) color.toArray(colors, start + 3 * corner);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

const toolHeight = (tool) => tool.thickness || tool.options.depth;

function toolMesh(tool, isPicked) {
  const outline = tool.ring.map((point) => new THREE.Vector2(...tool.place(point)));
  const mesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: toolHeight(tool), bevelEnabled: false }),
    new THREE.MeshStandardMaterial({
      color: isPicked ? TOOL_COLOR : OTHER_TOOL_COLOR,
      roughness: 0.5,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  mesh.position.z = tool.floorHeight + 0.05; // just off the floor, so the two don't flicker
  mesh.renderOrder = 2; // after the bin, so it shows through
  return mesh;
}

/**
 * Sets up the preview on a canvas. Gives back null when the browser has no WebGL.
 * With several tools, onPick(index) runs when one is tapped and onMove(index, x, y) when one was dragged that far in mm.
 */
export function createView(canvas, { onPick, onMove }) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  } catch {
    return null;
  }

  const camera = new THREE.PerspectiveCamera(32, 1, 1, 6000);
  camera.up.set(0, 0, 1);
  const orbit = new OrbitControls(camera, canvas);
  orbit.addEventListener('change', draw);

  const sun = new THREE.DirectionalLight(0xffffff, 2.3);
  sun.position.set(-160, -120, 330);
  const bin = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }),
  );
  const tools = new THREE.Group();
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8d8779, 1.9), sun, bin, tools);

  let plan = null;
  let frame = 0;

  function draw() {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      renderer.render(scene, camera);
    });
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    draw();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);

  function binCorners() {
    const corners = [];
    for (const x of [-plan.width / 2, plan.width / 2]) {
      for (const y of [-plan.length / 2, plan.length / 2]) {
        for (const z of [0, plan.fullHeight]) corners.push(new THREE.Vector3(x, y, z));
      }
    }
    return corners;
  }

  /** Looks at the whole bin from 'top', 'side' or 'angle'. */
  function look(name) {
    if (!plan) return;
    orbit.target.set(0, 0, plan.fullHeight / 2 - (name === 'top' ? 0 : 6));
    const direction = new THREE.Vector3(...DIRECTIONS[name]).normalize();
    let distance = 600;
    // Perspective means the right distance can't be worked out in one go, so close in on it.
    for (let i = 0; i < 6; i++) {
      camera.position.copy(direction).multiplyScalar(distance).add(orbit.target);
      camera.lookAt(orbit.target);
      camera.updateMatrixWorld();
      const onScreen = binCorners().map((corner) => corner.project(camera));
      const furthest = Math.max(...onScreen.flatMap(({ x, y }) => [Math.abs(x), Math.abs(y)]));
      distance *= furthest / FILL;
    }
    orbit.update();
    draw();
  }

  function show(mesh, newPlan, { picked, refit }) {
    plan = newPlan;
    drag = null;
    bin.geometry.dispose();
    bin.geometry = binGeometry(mesh, plan.bodyHeight);
    for (const old of tools.children) {
      old.geometry.dispose();
      old.material.dispose();
    }
    tools.clear();
    tools.add(...plan.tools.map((tool, i) => toolMesh(tool, i === picked)));
    if (refit) look('angle');
    else draw();
  }

  function setToolsVisible(visible) {
    tools.visible = visible;
    draw();
  }

  /* ---------- dragging a tool ---------- */

  let drag = null; // { index, mesh, surface, from }
  const pointer = new THREE.Raycaster();

  function aim({ clientX, clientY }) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    const onScreen = new THREE.Vector2(((clientX - left) / width) * 2 - 1, 1 - ((clientY - top) / height) * 2);
    pointer.setFromCamera(onScreen, camera);
  }
  const pointOn = (surface) => pointer.ray.intersectPlane(surface, new THREE.Vector3());

  canvas.addEventListener(
    'pointerdown',
    (event) => {
      if (!event.isPrimary || event.button || !tools.visible || tools.children.length < 2) return;
      aim(event);
      const [hit] = pointer.intersectObjects(tools.children);
      if (!hit) return;
      event.stopImmediatePropagation(); // so the camera stays still
      canvas.setPointerCapture(event.pointerId);
      const surface = new THREE.Plane(new THREE.Vector3(0, 0, 1), -hit.point.z);
      drag = { index: tools.children.indexOf(hit.object), mesh: hit.object, surface, from: hit.point };
    },
    { capture: true },
  );
  canvas.addEventListener('pointermove', (event) => {
    if (!drag || !event.isPrimary) return;
    aim(event);
    const point = pointOn(drag.surface);
    if (!point) return; // pointing at the sky
    drag.mesh.position.x = point.x - drag.from.x;
    drag.mesh.position.y = point.y - drag.from.y;
    draw();
  });
  canvas.addEventListener('pointerup', (event) => {
    if (!drag || !event.isPrimary) return;
    const { index, mesh } = drag;
    const { x, y } = mesh.position;
    drag = null;
    if (Math.hypot(x, y) > DRAG_START) return onMove(index, x, y);
    mesh.position.x = mesh.position.y = 0;
    onPick(index);
  });
  canvas.addEventListener('pointercancel', () => {
    if (!drag) return;
    drag.mesh.position.x = drag.mesh.position.y = 0;
    drag = null;
    draw();
  });

  return { show, look, setToolsVisible };
}
