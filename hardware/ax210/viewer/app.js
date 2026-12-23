import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const canvas = document.querySelector("#board-canvas");
const loadingScreen = document.querySelector("#loading-screen");
const loadingBar = document.querySelector("#loading-bar");
const loadingDetail = document.querySelector("#loading-detail");
const statusPill = document.querySelector("#status-pill");
const statusText = document.querySelector("#status-text");
const meshStat = document.querySelector("#mesh-stat");
const viewLabel = document.querySelector("#view-label");
const wireToggle = document.querySelector("#wire-toggle");
const spinToggle = document.querySelector("#spin-toggle");
const resetButton = document.querySelector("#reset-view");
const cardToggle = document.querySelector("#card-toggle");
const cardState = document.querySelector("#card-state");
const cardHint = document.querySelector("#card-hint");
const cardAction = document.querySelector("#card-action");

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
  logarithmicDepthBuffer: true,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x080b10, 0.035);

const camera = new THREE.PerspectiveCamera(
  33,
  window.innerWidth / window.innerHeight,
  0.002,
  100,
);

const renderTarget = new THREE.WebGLRenderTarget(1024, 1024, {
  type: THREE.HalfFloatType,
});
const pmrem = new THREE.PMREMGenerator(renderer);
const environment = new RoomEnvironment(renderer);
scene.environment = pmrem.fromScene(environment, 0.055, 0.1, 100, {
  renderTarget,
}).texture;
environment.dispose();
renderTarget.dispose();
pmrem.dispose();

const hemisphere = new THREE.HemisphereLight(0xd8eeff, 0x0a1017, 1.7);
scene.add(hemisphere);

const key = new THREE.DirectionalLight(0xfff5e4, 3.7);
key.position.set(-2.8, 4.2, -2.1);
scene.add(key);

const fill = new THREE.DirectionalLight(0xbde0ff, 2.35);
fill.position.set(3.4, 2.1, 2.5);
scene.add(fill);

const rim = new THREE.DirectionalLight(0xf6c96d, 2.1);
rim.position.set(0.5, -3.0, 1.4);
scene.add(rim);

const accentLight = new THREE.PointLight(0x63d8d0, 12, 5, 2);
accentLight.position.set(2.7, 0.45, -2.2);
scene.add(accentLight);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.rotateSpeed = 0.62;
controls.zoomSpeed = 0.9;
controls.panSpeed = 0.55;
controls.minDistance = 0.34;
controls.maxDistance = 6;
controls.target.set(0, 0, 0);

const boardGroup = new THREE.Group();
scene.add(boardGroup);

let wireframeGroup = null;
let activeView = "assembly";
let transition = null;
let loaded = false;
let autoSpin = false;
let cardGroup = null;
let cardInstalled = true;
let cardTargetProgress = 0;
let cardPlugProgress = 0;
let cardSlideDistance = 0;
let cardLiftDistance = 0;
let modelUniformScale = 1;

const views = {
  assembly: {
    label: "装配面",
    position: [0, -1.92, 0.0001],
    target: [0, 0, 0],
    up: [0, 0, -1],
    fit: 0.96,
  },
  board: {
    label: "主板面",
    position: [0, 1.92, 0.0001],
    target: [0, 0, 0],
    up: [0, 0, -1],
    fit: 0.96,
  },
  hero: {
    label: "三维",
    position: [-0.72, -1.16, -1.03],
    target: [0, -0.01, 0],
    up: [0, 1, 0],
    fit: 0.92,
  },
  ports: {
    label: "接口",
    position: [1.28, -0.76, 0.45],
    target: [0.22, -0.025, 0.06],
    up: [0, 1, 0],
    fit: 0.56,
  },
};

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

window.addEventListener("resize", resize);

function setStatus(text, ready = false) {
  statusText.textContent = text;
  statusPill.classList.toggle("is-ready", ready);
}

function createWireframe(root) {
  const group = new THREE.Group();
  group.name = "TopologyOverlay";
  const material = new THREE.LineBasicMaterial({
    color: 0x9fddd6,
    transparent: true,
    opacity: 0.23,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry) return;
    const geometry = new THREE.WireframeGeometry(object.geometry);
    const lines = new THREE.LineSegments(geometry, material);
    lines.matrixAutoUpdate = false;
    lines.matrix.copy(object.matrixWorld);
    lines.renderOrder = 4;
    group.add(lines);
  });
  group.visible = false;
  return group;
}

function calculateFitMultiplier(view) {
  if (view === "ports") return 1.23;
  return 1;
}

function setView(name, immediate = false) {
  const view = views[name];
  if (!view || !loaded) return;

  activeView = name;
  viewLabel.textContent = view.label;
  document.querySelectorAll(".view-button").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.view === name);
  });

  const destination = {
    position: new THREE.Vector3(...view.position),
    target: new THREE.Vector3(...view.target),
    up: new THREE.Vector3(...view.up),
    fit: view.fit * calculateFitMultiplier(name),
  };

  if (name === "hero") {
    destination.position.multiplyScalar(getHeroDistance());
    destination.target.set(0, -0.008, 0);
  } else if (name === "ports") {
    destination.position.multiplyScalar(getPortsDistance());
    destination.target.set(0.24, -0.018, 0.04);
  } else {
    destination.position.y = getFaceDistance(name) * Math.sign(destination.position.y);
  }

  if (immediate) {
    camera.position.copy(destination.position);
    camera.up.copy(destination.up);
    controls.target.copy(destination.target);
    controls.update();
    return;
  }

  transition = {
    start: performance.now(),
    duration: 560,
    fromPosition: camera.position.clone(),
    toPosition: destination.position,
    fromTarget: controls.target.clone(),
    toTarget: destination.target,
    fromUp: camera.up.clone(),
    toUp: destination.up,
  };
}

let normalizedSize = new THREE.Vector3(1, 0.1, 0.66);

function getFaceDistance(name) {
  const aspect = window.innerWidth / window.innerHeight;
  const width = normalizedSize.x;
  const depth = normalizedSize.z;
  const vfov = THREE.MathUtils.degToRad(camera.fov);
  const horizontalFov = 2 * Math.atan(Math.tan(vfov / 2) * aspect);
  const distanceWidth = width / (2 * Math.tan(horizontalFov / 2));
  const distanceDepth = depth / (2 * Math.tan(vfov / 2));
  const margin = name === "front" ? 1.12 : 1.14;
  return Math.max(distanceWidth, distanceDepth) * margin;
}

function getHeroDistance() {
  return Math.max(getFaceDistance("front") * 0.97, 1.44);
}

function getPortsDistance() {
  return Math.max(getFaceDistance("front") * 0.61, 0.82);
}

function updateTransition(now) {
  if (!transition) return;
  const elapsed = (now - transition.start) / transition.duration;
  const t = Math.min(elapsed, 1);
  const eased = 1 - Math.pow(1 - t, 3);
  camera.position.lerpVectors(transition.fromPosition, transition.toPosition, eased);
  controls.target.lerpVectors(transition.fromTarget, transition.toTarget, eased);
  camera.up.lerpVectors(transition.fromUp, transition.toUp, eased).normalize();
  if (t >= 1) transition = null;
}

function fitBoard(root) {
  const initialBox = new THREE.Box3().setFromObject(root);
  const size = initialBox.getSize(new THREE.Vector3());
  const maxSize = Math.max(size.x, size.y, size.z);
  const uniformScale = 1 / maxSize;
  modelUniformScale = uniformScale;

  const wrapper = new THREE.Group();
  wrapper.add(root);
  root.scale.setScalar(uniformScale);
  wrapper.updateMatrixWorld(true);

  const scaledBox = new THREE.Box3().setFromObject(root);
  const center = scaledBox.getCenter(new THREE.Vector3());
  root.position.sub(center);

  wrapper.updateMatrixWorld(true);
  const fittedBox = new THREE.Box3().setFromObject(root);
  normalizedSize = fittedBox.getSize(new THREE.Vector3());
  boardGroup.add(wrapper);
}

const loader = new GLTFLoader();
loader.load(
  "../LubanCat3_interactive.glb",
  (gltf) => {
    loadingBar.style.width = "82%";
    loadingDetail.textContent = "处理材质与环境光";

    const root = gltf.scene;
    root.updateMatrixWorld(true);

    cardGroup = new THREE.Group();
    cardGroup.name = "AX210_Plug";
    root.add(cardGroup);
    root.updateMatrixWorld(true);

    const movingParts = [];
    root.traverse((object) => {
      if (!object.isMesh) return;
      if (
        object.name.startsWith("AX210_Card_Plugged") ||
        object.name.startsWith("ASSY_AX210_Screw")
      ) {
        movingParts.push(object);
      }
    });
    movingParts.forEach((object) => cardGroup.attach(object));
    root.updateMatrixWorld(true);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    root.traverse((object) => {
      if (!object.isMesh) return;
      object.frustumCulled = true;
      const isFlushDetail =
        /(_photo|_label|_slot|_seam|_face)/i.test(object.name) ||
        /Photo/i.test(object.material?.name ?? "");
      if (object.material) {
        const materials = Array.isArray(object.material)
          ? object.material
          : [object.material];
        materials.forEach((material) => {
          if ("envMapIntensity" in material) material.envMapIntensity = 0.72;
          if (material.map) {
            material.map.anisotropy = maxAnisotropy;
            material.map.minFilter = THREE.LinearMipmapLinearFilter;
            material.map.magFilter = THREE.LinearFilter;
            material.map.generateMipmaps = true;
            material.map.needsUpdate = true;
          }
          if (isFlushDetail) {
            material.polygonOffset = true;
            material.polygonOffsetFactor = -4;
            material.polygonOffsetUnits = -4;
            material.depthWrite = false;
          }
          material.needsUpdate = true;
        });
      }
    });

    fitBoard(root);
    cardSlideDistance = (normalizedSize.x * 0.40) / modelUniformScale;
    cardLiftDistance = (normalizedSize.x * 0.032) / modelUniformScale;
    wireframeGroup = createWireframe(root);
    boardGroup.add(wireframeGroup);

    let meshes = 0;
    let triangles = 0;
    root.traverse((object) => {
      if (!object.isMesh || !object.geometry) return;
      meshes += 1;
      const geometry = object.geometry;
      if (geometry.index) triangles += geometry.index.count / 3;
      else if (geometry.attributes.position) {
        triangles += geometry.attributes.position.count / 3;
      }
    });

    meshStat.textContent = `${Math.round(triangles).toLocaleString()} 三角面`;
    window.__viewerDebug = () => ({
      camera: camera.position.toArray(),
      target: controls.target.toArray(),
      up: camera.up.toArray(),
      normalizedSize: normalizedSize.toArray(),
      fov: camera.fov,
      aspect: camera.aspect,
      cardInstalled,
      cardPlugProgress,
    });
    loadingBar.style.width = "100%";
    loadingDetail.textContent = "已载入模型与贴图";
    loaded = true;
    setView("assembly", true);

    window.setTimeout(() => {
      loadingScreen.classList.add("is-hidden");
      setStatus("实时 3D · 可旋转", true);
    }, 260);
  },
  (event) => {
    if (!event.total) return;
    const progress = Math.min(80, Math.round((event.loaded / event.total) * 80));
    loadingBar.style.width = `${progress}%`;
    loadingDetail.textContent = `${Math.round((event.loaded / event.total) * 100)}% · 读取几何与贴图`;
  },
  (error) => {
    console.error(error);
    setStatus("载入失败");
    loadingDetail.textContent = "GLB 读取失败，请确认本地服务已启动";
    document.querySelector(".loading-screen p").textContent = "模型载入失败";
  },
);

document.querySelectorAll(".view-button").forEach((button) => {
  button.addEventListener("click", () => setView(button.dataset.view));
});

wireToggle.addEventListener("change", () => {
  if (wireframeGroup) wireframeGroup.visible = wireToggle.checked;
});

spinToggle.addEventListener("change", () => {
  autoSpin = spinToggle.checked;
});

function setCardInstalled(installed) {
  cardInstalled = installed;
  cardTargetProgress = installed ? 0 : 1;
  cardToggle.classList.toggle("is-removed", !installed);
  cardToggle.setAttribute("aria-pressed", String(installed));
  cardState.textContent = installed ? "AX210 已插入" : "AX210 已拔出";
  cardHint.textContent = installed ? "点击拔出网卡" : "点击插回槽位";
  cardAction.textContent = installed ? "拔出" : "插入";
}

cardToggle.addEventListener("click", () => {
  setCardInstalled(!cardInstalled);
});

resetButton.addEventListener("click", () => {
  spinToggle.checked = false;
  autoSpin = false;
  controllerReset();
  setView("assembly");
});

function controllerReset() {
  transition = null;
  controls.target.set(0, 0, 0);
}

window.addEventListener("keydown", (event) => {
  if (event.key.toLowerCase() === "r") {
    spinToggle.checked = false;
    autoSpin = false;
    controllerReset();
    setView("assembly");
  }
  if (event.key === "1") setView("assembly");
  if (event.key === "2") setView("board");
  if (event.key === "3") setView("hero");
  if (event.key === "4") setView("ports");
});

controls.addEventListener("start", () => {
  transition = null;
});

const clock = new THREE.Clock();

function animate(now) {
  requestAnimationFrame(animate);
  const delta = clock.getDelta();
  updateTransition(now);

  if (autoSpin && loaded && !transition) {
    boardGroup.rotation.y += delta * 0.22;
  }

  if (cardGroup) {
    cardPlugProgress = THREE.MathUtils.damp(
      cardPlugProgress,
      cardTargetProgress,
      8.5,
      delta,
    );
    cardGroup.position.x = cardPlugProgress * cardSlideDistance;
    cardGroup.position.y = -cardPlugProgress * cardLiftDistance;
  }

  controls.update();
  renderer.render(scene, camera);
}

requestAnimationFrame(animate);
