import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/examples/jsm/lights/RectAreaLightUniformsLib.js';
import { applyTreePose, buildEcoTree, type EcoTreeRig } from './buildEcoTree';

export interface EcoTreeCanvasProps {
  /** Scroll-driven canopy disassembly progress 0 (intact) -> 1 (fully layered). */
  explodeProgressRef: React.MutableRefObject<number>;
  className?: string;
}

function detectSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const rendererStr = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '');
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererStr);
  } catch {
    return false;
  }
}

export const EcoTreeCanvas: React.FC<EcoTreeCanvasProps> = ({
  explodeProgressRef,
  className,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const gl = renderer.getContext();
    const isSoftwareGl = detectSoftwareGl(gl);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setClearColor(0x000000, 0);

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.transform = 'translateZ(0)';
    renderer.domElement.style.willChange = 'transform';
    renderer.domElement.setAttribute('aria-hidden', 'true');

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Scene & Camera
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 60);
    camera.position.set(0.35, 0.85, 11.4);
    camera.lookAt(0.3, 0.35, 0);

    // HDRI-like RoomEnvironment reflections via PMREMGenerator (works identically on software GL & GPU)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();

    // Sculptural Gallery Lighting — crisp leaf highlights, bark depth, strong rim separation
    const hemiLight = new THREE.HemisphereLight(0xf6f8fb, 0x1a1c20, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
    keyLight.position.set(6.5, 8.5, 6.2);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.camera.near = 1;
      keyLight.shadow.camera.far = 26;
      keyLight.shadow.camera.left = -6;
      keyLight.shadow.camera.right = 6;
      keyLight.shadow.camera.top = 7;
      keyLight.shadow.camera.bottom = -5;
      keyLight.shadow.bias = -0.0005;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xd8e0ea, 1.8);
    rimLight.position.set(-6.5, 4.2, -5.2);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight(0xc2c8d1, 0.85);
    fillLight.position.set(-4.0, -2.0, 4.5);
    scene.add(fillLight);

    let softbox: THREE.RectAreaLight | null = null;
    if (!isSoftwareGl) {
      RectAreaLightUniformsLib.init();
      softbox = new THREE.RectAreaLight(0xffffff, 2.8, 8, 4);
      softbox.position.set(2.5, 6.5, 4.5);
      softbox.lookAt(0, 1, 0);
      scene.add(softbox);
    }

    // Build Procedural EcoSphere Tree
    const maxAniso = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    const rig: EcoTreeRig = buildEcoTree(maxAniso, isSoftwareGl);
    scene.add(rig.root);

    const updateCameraFit = (w: number, h: number) => {
      const aspect = w / Math.max(h, 1);
      camera.aspect = aspect;
      if (aspect < 0.85) {
        camera.position.set(0, 0.95, 17.2);
        rig.root.scale.setScalar(0.66);
      } else if (aspect < 1.25) {
        camera.position.set(0.3, 0.95, 13.8);
        rig.root.scale.setScalar(0.8);
      } else {
        camera.position.set(0.35, 0.95, 12.6);
        rig.root.scale.setScalar(0.88);
      }
      camera.updateProjectionMatrix();
    };
    updateCameraFit(width, height);

    let smoothedExplode = explodeProgressRef.current;
    let smoothedPX = 0;
    let smoothedPY = 0;
    let rafId = 0;
    let disposed = false;
    let isVisible = true;
    let isTabActive = !document.hidden;
    let readyFlagSet = false;
    let lastDatasetExplode = '';
    let lastTime = performance.now();
    const startTime = lastTime;

    const renderFrame = (now: number) => {
      if (disposed) return;
      // Frame-rate-independent dt supporting 60Hz, 90Hz, 120Hz, 144Hz+ displays cleanly
      const rawDt = (now - lastTime) / 1000;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const targetExplode = explodeProgressRef.current;
      smoothedExplode = THREE.MathUtils.damp(
        smoothedExplode,
        targetExplode,
        isSoftwareGl ? 18 : 7.5,
        dt,
      );
      smoothedPX = THREE.MathUtils.damp(smoothedPX, pointerRef.current.x, 8.0, dt);
      smoothedPY = THREE.MathUtils.damp(smoothedPY, pointerRef.current.y, 8.0, dt);

      applyTreePose(rig, smoothedExplode, elapsed, smoothedPX, smoothedPY, prefersReducedMotion);

      if (camera.aspect < 0.95) {
        rig.root.position.x = 0;
        rig.root.position.y = THREE.MathUtils.lerp(0.45, -0.1, smoothedExplode);
      }

      // Gently pull camera back during full disassembly so soaring crown + deep roots fit cleanly
      const baseZ = camera.aspect < 0.85 ? 17.2 : camera.aspect < 1.25 ? 13.8 : 12.6;
      camera.position.z = baseZ + smoothedExplode * (camera.aspect < 0.85 ? 4.2 : 5.4);
      camera.position.y = THREE.MathUtils.lerp(0.95, 1.45, smoothedExplode);
      camera.lookAt(camera.aspect < 0.95 ? 0 : 0.45, THREE.MathUtils.lerp(0.35, 0.65, smoothedExplode), 0);

      renderer.render(scene, camera);
      if (!readyFlagSet) {
        readyFlagSet = true;
        container.dataset.treeReady = 'true';
      }
      const nextExplodeStr = smoothedExplode.toFixed(2);
      if (nextExplodeStr !== lastDatasetExplode) {
        lastDatasetExplode = nextExplodeStr;
        container.dataset.treeExplode = nextExplodeStr;
      }
    };

    renderFrame(performance.now());

    let pendingSoftRender = false;
    const scheduleSoftwareRender = () => {
      if (pendingSoftRender || disposed || !isVisible || !isTabActive) return;
      pendingSoftRender = true;
      rafId = requestAnimationFrame((now) => {
        pendingSoftRender = false;
        smoothedExplode = explodeProgressRef.current;
        smoothedPX = pointerRef.current.x;
        smoothedPY = pointerRef.current.y;
        renderFrame(now);
      });
    };

    const tick = (now: number) => {
      if (disposed || !isVisible || !isTabActive) {
        rafId = 0;
        return;
      }
      renderFrame(now);
      rafId = requestAnimationFrame(tick);
    };

    const startLoop = () => {
      if (isSoftwareGl || disposed || rafId !== 0 || !isVisible || !isTabActive) return;
      lastTime = performance.now();
      rafId = requestAnimationFrame(tick);
    };

    const stopLoop = () => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    if (!isSoftwareGl) {
      startLoop();
    }

    // Pause WebGL rendering whenever the hero scrolls out of view or the tab is hidden
    const intersectionObserver = new IntersectionObserver(
      (entries) => {
        const nextVisible = entries.some((entry) => entry.isIntersecting);
        if (nextVisible === isVisible) return;
        isVisible = nextVisible;
        if (isVisible && isTabActive) {
          if (isSoftwareGl) {
            scheduleSoftwareRender();
          } else {
            startLoop();
          }
        } else {
          stopLoop();
        }
      },
      { threshold: 0.01 },
    );
    intersectionObserver.observe(container);

    const onVisibilityChange = () => {
      isTabActive = !document.hidden;
      if (isVisible && isTabActive) {
        if (!isSoftwareGl) startLoop();
      } else {
        stopLoop();
      }
    };

    const onScroll = () => {
      if (isSoftwareGl) {
        scheduleSoftwareRender();
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isVisible) return;
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = (e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1;
      pointerRef.current.x = THREE.MathUtils.clamp(nx, -1, 1);
      pointerRef.current.y = THREE.MathUtils.clamp(-ny, -1, 1);
      if (isSoftwareGl) {
        scheduleSoftwareRender();
      }
    };

    let resizeRaf = 0;
    const onResize = () => {
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      resizeRaf = requestAnimationFrame(() => {
        resizeRaf = 0;
        const nw = Math.max(container.clientWidth, 320);
        const nh = Math.max(container.clientHeight, 320);
        renderer.setSize(nw, nh, false);
        updateCameraFit(nw, nh);
        if (isSoftwareGl) {
          scheduleSoftwareRender();
        }
      });
    };

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });

    const onContextLost = (e: Event) => {
      e.preventDefault();
      stopLoop();
    };
    const onContextRestored = () => {
      renderFrame(performance.now());
      if (!isSoftwareGl) {
        startLoop();
      }
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    return () => {
      disposed = true;
      stopLoop();
      if (resizeRaf) cancelAnimationFrame(resizeRaf);
      intersectionObserver.disconnect();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('scroll', onScroll);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', onContextRestored);
      rig.dispose();
      envTarget.dispose();
      pmrem.dispose();
      if (softbox) scene.remove(softbox);
      renderer.dispose();
      container.innerHTML = '';
    };
  }, [explodeProgressRef]);

  if (webglFailed) {
    return (
      <div
        className={className}
        aria-label="EcoSphere living canopy botanical illustration"
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      >
        <div className="w-64 h-64 rounded-full border border-white/25 bg-gradient-to-br from-zinc-300/20 via-zinc-800/40 to-black flex items-center justify-center">
          <div className="w-44 h-44 rounded-full border border-white/20 flex items-center justify-center font-mono text-xs tracking-[0.2em] text-zinc-300">
            ECOSPHERE · TREE
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={mountRef}
      data-tree-mount="true"
      className={className}
      aria-label="Interactive 3D EcoSphere living tree model with scroll-driven botanical layers"
      role="img"
    />
  );
};
