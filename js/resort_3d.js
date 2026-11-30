/* ==========================================================================
   ReservaDirecta Cabañas — Mapa Interactivo 3D del Complejo (Three.js + Fallback 2D)
   ========================================================================== */
(function (root) {
  'use strict';

  const RD = (root.RD = root.RD || {});

  function hasWebGL() {
    try {
      const c = document.createElement('canvas');
      return Boolean(c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'));
    } catch (_) {
      return false;
    }
  }

  const MOODS = {
    day: {
      sky: '#DCE8EC',
      fog: '#DCE8EC',
      hemiSky: '#F2FAFF',
      hemiGround: '#3E5B45',
      hemiInt: 1.05,
      sunCol: '#FFF8E8',
      sunInt: 1.35,
      sunPos: [9, 13, 8],
      winCol: '#C9DCE6',
      winEmissive: '#3D5666',
      winEmInt: 0.25,
      waterCol: '#24586E',
    },
    dusk: {
      sky: '#1D3338',
      fog: '#1D3338',
      hemiSky: '#F2AA78',
      hemiGround: '#182A22',
      hemiInt: 0.85,
      sunCol: '#FF9E5E',
      sunInt: 1.25,
      sunPos: [-11, 5.5, -7],
      winCol: '#FFCF7A',
      winEmissive: '#FFAA3B',
      winEmInt: 1.35,
      waterCol: '#173A4A',
    },
    night: {
      sky: '#0B151B',
      fog: '#0B151B',
      hemiSky: '#5C7FA8',
      hemiGround: '#0D1712',
      hemiInt: 0.65,
      sunCol: '#A9C8F5',
      sunInt: 0.85,
      sunPos: [7, 11, -9],
      winCol: '#FFE19C',
      winEmissive: '#FFB347',
      winEmInt: 1.85,
      waterCol: '#0D2330',
    },
  };

  class Resort3DEngine {
    constructor(canvas, opts) {
      this.canvas = canvas;
      this.opts = opts || {};
      this.onSelectUnit = typeof this.opts.onSelectUnit === 'function' ? this.opts.onSelectUnit : null;
      this.mood = this.opts.mood || 'dusk';
      this.units = [];
      this.availabilityMap = {};
      this.selectedUnitId = '';

      this.mode = 'none';
      this.scene = null;
      this.camera = null;
      this.renderer = null;
      this.controls = null;
      this.raycaster = null;
      this.cabinGroups = [];
      this.cabinTargets = [];
      this.windowMaterials = [];
      this.hemiLight = null;
      this.sunLight = null;
      this.waterMesh = null;

      this.needsRender = true;
      this.idleFrames = 14;
      this.inViewport = true;
      this.disposed = false;
      this.rafId = null;
      this.cameraTransition = null;

      this.fallbackCtx = null;
      this.fallbackYaw = -0.52;
      this.fallbackPitch = 0.48;
      this.fallbackHitBoxes = [];

      this._init();
    }

    _getSize() {
      const parent = this.canvas.parentElement;
      const r = parent ? parent.getBoundingClientRect() : { width: 960, height: 460 };
      return {
        w: Math.max(300, Math.round(r.width || 960)),
        h: Math.max(300, Math.round(r.height || 460)),
      };
    }

    _init() {
      const THREE = root.THREE;
      if (THREE && hasWebGL()) {
        try {
          this._initWebGL(THREE);
          this.mode = 'webgl';
          this._observeVisibility();
          this._startLoop();
          return;
        } catch (err) {
          console.warn('Resort3D WebGL fallback to 2D:', err);
        }
      }
      this.mode = 'canvas2d';
      this._init2D();
    }

    _initWebGL(THREE) {
      this.THREE = THREE;
      const { w, h } = this._getSize();
      const m = MOODS[this.mood] || MOODS.dusk;

      const renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false });
      renderer.setPixelRatio(Math.min(root.devicePixelRatio || 1, 1.5));
      renderer.setSize(w, h, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      if ('outputColorSpace' in renderer && THREE.SRGBColorSpace) {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
      }
      this.renderer = renderer;

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(m.sky);
      scene.fog = new THREE.FogExp2(m.fog, 0.026);
      this.scene = scene;

      const camera = new THREE.PerspectiveCamera(40, w / h, 0.2, 80);
      camera.position.set(0.8, 7.6, 12.6);
      this.camera = camera;

      const OrbitCtor = THREE.OrbitControls || root.OrbitControls;
      const controls = new OrbitCtor(camera, this.canvas);
      controls.enableDamping = true;
      controls.dampingFactor = 0.08;
      controls.maxPolarAngle = Math.PI * 0.45;
      controls.minPolarAngle = 0.28;
      controls.minDistance = 4.5;
      controls.maxDistance = 21;
      controls.target.set(0, 0.5, -0.8);
      controls.update();
      controls.addEventListener('change', () => this.requestRender(16));
      this.controls = controls;

      this.hemiLight = new THREE.HemisphereLight(m.hemiSky, m.hemiGround, m.hemiInt);
      scene.add(this.hemiLight);

      this.sunLight = new THREE.DirectionalLight(m.sunCol, m.sunInt);
      this.sunLight.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.width = 1024;
      this.sunLight.shadow.mapSize.height = 1024;
      this.sunLight.shadow.camera.near = 1;
      this.sunLight.shadow.camera.far = 34;
      this.sunLight.shadow.camera.left = -12;
      this.sunLight.shadow.camera.right = 12;
      this.sunLight.shadow.camera.top = 12;
      this.sunLight.shadow.camera.bottom = -12;
      scene.add(this.sunLight);

      this.raycaster = new THREE.Raycaster();
      this._buildLandscape(THREE, m);

      this.cabinsRoot = new THREE.Group();
      scene.add(this.cabinsRoot);

      this._bindWebGLEvents();
    }

    _buildLandscape(THREE, mood) {
      // Sculpted forest valley ground
      const groundGeo = new THREE.PlaneGeometry(36, 28, 36, 28);
      groundGeo.rotateX(-Math.PI / 2);
      const pos = groundGeo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        // Lake basin in foreground-right (z > 2.2), rising Andean ridge at back (z < -4.5)
        let y = 0.08;
        if (z > 1.8) {
          y = -0.36 - Math.min(0.45, (z - 1.8) * 0.14);
        } else if (z < -4.2) {
          y = Math.pow((-z - 4.2) * 0.38, 1.32) + Math.sin(x * 0.55) * 0.45;
        } else {
          y += Math.sin(x * 0.4) * 0.1 + Math.cos(z * 0.5) * 0.08;
        }
        pos.setY(i, y);
      }
      groundGeo.computeVertexNormals();
      const groundMat = new THREE.MeshStandardMaterial({ color: '#274233', roughness: 0.92, metalness: 0.02, flatShading: true });
      const ground = new THREE.Mesh(groundGeo, groundMat);
      ground.receiveShadow = true;
      this.scene.add(ground);

      // Mountain ridge backdrop with snow peaks
      const ridgeMat = new THREE.MeshStandardMaterial({ color: '#33434E', roughness: 0.9, flatShading: true });
      const snowMat = new THREE.MeshStandardMaterial({ color: '#EEF4F8', roughness: 0.85, flatShading: true });
      const peaks = [
        { x: -7.5, z: -10.5, r: 4.4, h: 5.4 },
        { x: -1.8, z: -11.8, r: 5.2, h: 6.8 },
        { x: 5.0, z: -10.6, r: 4.6, h: 5.8 },
        { x: 10.2, z: -9.8, r: 3.8, h: 4.5 },
      ];
      peaks.forEach((pk) => {
        const mGeo = new THREE.ConeGeometry(pk.r, pk.h, 6);
        const mMesh = new THREE.Mesh(mGeo, ridgeMat);
        mMesh.position.set(pk.x, pk.h * 0.42, pk.z);
        mMesh.rotation.y = pk.x * 0.2;
        this.scene.add(mMesh);

        const capGeo = new THREE.ConeGeometry(pk.r * 0.34, pk.h * 0.32, 6);
        const capMesh = new THREE.Mesh(capGeo, snowMat);
        capMesh.position.set(pk.x, pk.h * 0.42 + pk.h * 0.34, pk.z);
        capMesh.rotation.y = pk.x * 0.2;
        this.scene.add(capMesh);
      });

      // Glacial lake water plane
      const waterGeo = new THREE.PlaneGeometry(36, 12);
      waterGeo.rotateX(-Math.PI / 2);
      const waterMat = new THREE.MeshStandardMaterial({
        color: mood.waterCol,
        roughness: 0.18,
        metalness: 0.45,
      });
      this.waterMesh = new THREE.Mesh(waterGeo, waterMat);
      this.waterMesh.position.set(0, -0.08, 7.6);
      this.waterMesh.receiveShadow = true;
      this.scene.add(this.waterMesh);

      // Wooden dock stretching over lake
      const dockMat = new THREE.MeshStandardMaterial({ color: '#7A5438', roughness: 0.85 });
      const dock = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.08, 3.4), dockMat);
      dock.position.set(1.6, 0.06, 3.0);
      dock.castShadow = true;
      this.scene.add(dock);

      // Stone pathway winding between cabins
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#9D9689', roughness: 0.9 });
      for (let i = -5; i <= 5; i += 0.85) {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.04, 7), stoneMat);
        st.position.set(i * 0.95, 0.14, 0.2 + Math.sin(i * 0.6) * 0.55);
        st.receiveShadow = true;
        this.scene.add(st);
      }

      // Stylized Patagonian pines
      const trunkMat = new THREE.MeshStandardMaterial({ color: '#4E3728', roughness: 0.9 });
      const pineMat1 = new THREE.MeshStandardMaterial({ color: '#1B3D2C', roughness: 0.88, flatShading: true });
      const pineMat2 = new THREE.MeshStandardMaterial({ color: '#244D38', roughness: 0.88, flatShading: true });
      const treeCoords = [
        [-7.2, -3.5, 1.1], [-6.3, -1.2, 0.9], [-5.8, -5.1, 1.2], [-3.2, -5.2, 1.05],
        [-0.3, -5.4, 1.15], [0.6, -2.1, 0.85], [4.2, -4.8, 1.1], [6.4, -3.2, 1.0],
        [7.2, -1.0, 0.95], [6.8, -5.4, 1.25], [-7.8, 0.6, 0.9], [3.5, -5.8, 1.0],
      ];
      treeCoords.forEach(([tx, tz, sc], idx) => {
        const tg = new THREE.Group();
        tg.position.set(tx, 0.1, tz);
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.7, 6), trunkMat);
        trunk.position.y = 0.35;
        tg.add(trunk);
        const cMat = idx % 2 === 0 ? pineMat1 : pineMat2;
        for (let l = 0; l < 3; l++) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry((0.72 - l * 0.16) * sc, (1.1 - l * 0.14) * sc, 7), cMat);
          cone.position.y = (0.85 + l * 0.55) * sc;
          cone.castShadow = true;
          tg.add(cone);
        }
        this.scene.add(tg);
      });
    }

    _buildCabinMesh(unit, idx, isSelected, isAvailable, mood) {
      const THREE = this.THREE || root.THREE;
      const g = new THREE.Group();
      const fallbackPos = [
        { x: -4.2, z: -2.1, rotY: 0.25, style: 'aframe' },
        { x: -1.4, z: -3.6, rotY: -0.15, style: 'suite' },
        { x: 2.3, z: -2.4, rotY: -0.35, style: 'chalet' },
        { x: 4.5, z: 0.4, rotY: -0.65, style: 'lodge' },
      ];
      const mp = unit.mapPos || fallbackPos[idx % fallbackPos.length];
      const style = mp.style || 'aframe';

      g.position.set(mp.x, 0.12, mp.z);
      g.rotation.y = mp.rotY || 0;

      const cedarMat = new THREE.MeshStandardMaterial({ color: '#8C5835', roughness: 0.78 });
      const darkRoofMat = new THREE.MeshStandardMaterial({ color: '#1F262A', roughness: 0.55, metalness: 0.25 });
      const deckMat = new THREE.MeshStandardMaterial({ color: '#6E4B32', roughness: 0.85 });
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#5A5E60', roughness: 0.9 });
      const winMat = new THREE.MeshStandardMaterial({
        color: mood.winCol,
        emissive: mood.winEmissive,
        emissiveIntensity: mood.winEmInt,
        roughness: 0.18,
      });
      this.windowMaterials.push(winMat);

      // Stone foundation + timber deck
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.22, 2.5), stoneMat);
      base.position.y = 0.11;
      base.castShadow = true;
      base.receiveShadow = true;
      g.add(base);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.08, 1.0), deckMat);
      deck.position.set(0, 0.22, 1.35);
      deck.castShadow = true;
      g.add(deck);

      if (style === 'aframe') {
        const wallH = 1.25;
        const leftRoof = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.9, 2.2), darkRoofMat);
        leftRoof.position.set(-0.56, 0.92, 0);
        leftRoof.rotation.z = -0.52;
        leftRoof.castShadow = true;
        g.add(leftRoof);
        const rightRoof = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.9, 2.2), darkRoofMat);
        rightRoof.position.set(0.56, 0.92, 0);
        rightRoof.rotation.z = 0.52;
        rightRoof.castShadow = true;
        g.add(rightRoof);

        const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, wallH, 1.95), cedarMat);
        body.position.set(0, 0.22 + wallH / 2, 0);
        body.castShadow = true;
        g.add(body);

        const glass = new THREE.Mesh(new THREE.PlaneGeometry(1.22, 1.05), winMat);
        glass.position.set(0, 0.86, 0.99);
        g.add(glass);
      } else {
        const w = style === 'chalet' ? 2.15 : 1.75;
        const h = style === 'chalet' ? 1.35 : 1.05;
        const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.8), cedarMat);
        body.position.set(0, 0.22 + h / 2, 0);
        body.castShadow = true;
        g.add(body);

        const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.36, 0.12, 2.1), darkRoofMat);
        roof.position.set(0, 0.22 + h + 0.08, 0);
        roof.rotation.z = style === 'suite' ? -0.14 : 0.08;
        roof.castShadow = true;
        g.add(roof);

        const glass = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.72, h * 0.68), winMat);
        glass.position.set(0, 0.22 + h * 0.52, 0.91);
        g.add(glass);
      }

      // Availability beacon floating above cabin
      const beaconColor = isAvailable ? '#25A56A' : '#D4573B';
      const beacon = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.16, 0),
        new THREE.MeshBasicMaterial({ color: beaconColor })
      );
      beacon.position.set(0, 2.25, 0);
      g.add(beacon);

      // Gold selection ring on ground
      if (isSelected) {
        const ringGeo = new THREE.RingGeometry(1.45, 1.65, 32);
        ringGeo.rotateX(-Math.PI / 2);
        const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#E0B56E', side: THREE.DoubleSide }));
        ring.position.set(0, 0.14, 0.2);
        g.add(ring);
      }

      g.userData.unitId = unit.id;
      return g;
    }

    setMood(moodKey) {
      if (!MOODS[moodKey]) return;
      this.mood = moodKey;
      if (this.mode !== 'webgl' || !this.scene) {
        this._render2D();
        return;
      }
      const m = MOODS[moodKey];
      const THREE = root.THREE;
      this.scene.background = new THREE.Color(m.sky);
      this.scene.fog.color.set(m.fog);
      this.hemiLight.color.set(m.hemiSky);
      this.hemiLight.groundColor.set(m.hemiGround);
      this.hemiLight.intensity = m.hemiInt;
      this.sunLight.color.set(m.sunCol);
      this.sunLight.intensity = m.sunInt;
      this.sunLight.position.set(m.sunPos[0], m.sunPos[1], m.sunPos[2]);
      if (this.waterMesh) this.waterMesh.material.color.set(m.waterCol);
      this.windowMaterials.forEach((mat) => {
        mat.color.set(m.winCol);
        mat.emissive.set(m.winEmissive);
        mat.emissiveIntensity = m.winEmInt;
      });
      this.requestRender(10);
    }

    syncState(units, selectedUnitId, availabilityMap) {
      this.units = Array.isArray(units) ? units.filter((u) => u.active !== false) : [];
      this.selectedUnitId = selectedUnitId || (this.units[0] && this.units[0].id) || '';
      this.availabilityMap = availabilityMap || {};

      if (this.mode === 'canvas2d') {
        this._render2D();
        return;
      }
      if (this.mode !== 'webgl' || !this.cabinsRoot) return;

      while (this.cabinsRoot.children.length > 0) {
        const ch = this.cabinsRoot.children[0];
        this.cabinsRoot.remove(ch);
      }
      this.cabinGroups = [];
      this.cabinTargets = [];
      this.windowMaterials = [];

      const m = MOODS[this.mood] || MOODS.dusk;
      this.units.forEach((u, idx) => {
        const isSel = u.id === this.selectedUnitId;
        const isAvail = this.availabilityMap[u.id] !== false;
        const meshGroup = this._buildCabinMesh(u, idx, isSel, isAvail, m);
        this.cabinsRoot.add(meshGroup);
        this.cabinGroups.push(meshGroup);
        meshGroup.traverse((child) => {
          if (child.isMesh) {
            child.userData.unitId = u.id;
            this.cabinTargets.push(child);
          }
        });
      });
      this.requestRender(14);
    }

    focusUnit(unitId) {
      if (this.mode !== 'webgl' || !this.camera || !this.controls) return;
      const grp = this.cabinGroups.find((g) => g.userData.unitId === unitId);
      if (!grp) return;
      const THREE = root.THREE;
      const tgt = new THREE.Vector3(grp.position.x, 0.7, grp.position.z);
      const pos = new THREE.Vector3(grp.position.x + 2.4, 3.8, grp.position.z + 5.6);
      this.cameraTransition = {
        startPos: this.camera.position.clone(),
        endPos: pos,
        startTarget: this.controls.target.clone(),
        endTarget: tgt,
        progress: 0,
      };
      this.requestRender(28);
    }

    resetOverview() {
      if (this.mode !== 'webgl' || !this.camera || !this.controls) return;
      const THREE = root.THREE;
      this.cameraTransition = {
        startPos: this.camera.position.clone(),
        endPos: new THREE.Vector3(0.8, 7.6, 12.6),
        startTarget: this.controls.target.clone(),
        endTarget: new THREE.Vector3(0, 0.5, -0.8),
        progress: 0,
      };
      this.requestRender(28);
    }

    requestRender(frames = 10) {
      this.needsRender = true;
      this.idleFrames = Math.max(this.idleFrames || 0, frames);
    }

    _bindWebGLEvents() {
      const THREE = root.THREE;
      const vec = new THREE.Vector2();
      let downPt = { x: 0, y: 0 };

      this._onDown = (e) => {
        downPt = { x: e.clientX, y: e.clientY };
      };
      this._onUp = (e) => {
        const dist = Math.hypot(e.clientX - downPt.x, e.clientY - downPt.y);
        if (dist > 6 || !this.cabinTargets.length) return;
        const rect = this.canvas.getBoundingClientRect();
        vec.set(
          ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
          -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1
        );
        this.raycaster.setFromCamera(vec, this.camera);
        const hits = this.raycaster.intersectObjects(this.cabinTargets, false);
        if (hits.length > 0 && hits[0].object.userData.unitId) {
          const uid = hits[0].object.userData.unitId;
          this.focusUnit(uid);
          if (this.onSelectUnit) this.onSelectUnit(uid);
        }
      };
      this._onResize = () => {
        const { w, h } = this._getSize();
        if (this.renderer && this.camera) {
          this.renderer.setSize(w, h, false);
          this.camera.aspect = w / h;
          this.camera.updateProjectionMatrix();
          this.requestRender(6);
        }
      };

      this.canvas.addEventListener('pointerdown', this._onDown);
      this.canvas.addEventListener('pointerup', this._onUp);
      root.addEventListener('resize', this._onResize);
    }

    _observeVisibility() {
      if (typeof IntersectionObserver !== 'function') return;
      this._io = new IntersectionObserver(
        (entries) => {
          entries.forEach((en) => {
            this.inViewport = en.isIntersecting;
            if (this.inViewport) this.requestRender(6);
          });
        },
        { threshold: 0.05 }
      );
      this._io.observe(this.canvas);
    }

    _startLoop() {
      if (this.rafId) cancelAnimationFrame(this.rafId);
      const tick = () => {
        if (this.disposed) return;
        this.rafId = requestAnimationFrame(tick);
        if (!this.inViewport) return;

        let animating = false;
        if (this.cameraTransition) {
          this.cameraTransition.progress = Math.min(1, this.cameraTransition.progress + 0.09);
          const t = this.cameraTransition.progress;
          const ease = 1 - Math.pow(1 - t, 3);
          this.camera.position.lerpVectors(this.cameraTransition.startPos, this.cameraTransition.endPos, ease);
          this.controls.target.lerpVectors(this.cameraTransition.startTarget, this.cameraTransition.endTarget, ease);
          if (t >= 1) this.cameraTransition = null;
          animating = true;
        }

        if (animating || this.needsRender || this.idleFrames > 0) {
          if (this.idleFrames > 0) this.idleFrames -= 1;
          this.needsRender = false;
          this.controls.update();
          this.renderer.render(this.scene, this.camera);
        }
      };
      tick();
    }

    /* ==================== FALLBACK ISOMÉTRICO 2D (SIN WEBGL) ==================== */
    _init2D() {
      this.fallbackCtx = this.canvas.getContext('2d');
      this._onResize2d = () => this._render2D();
      this._onClick2d = (e) => {
        const rect = this.canvas.getBoundingClientRect();
        const px = e.clientX - rect.left;
        const py = e.clientY - rect.top;
        for (const hb of this.fallbackHitBoxes) {
          if (px >= hb.x1 && px <= hb.x2 && py >= hb.y1 && py <= hb.y2) {
            if (this.onSelectUnit) this.onSelectUnit(hb.unitId);
            return;
          }
        }
      };
      root.addEventListener('resize', this._onResize2d);
      this.canvas.addEventListener('click', this._onClick2d);
      this._render2D();
    }

    _render2D() {
      if (!this.fallbackCtx || !this.canvas) return;
      const { w, h } = this._getSize();
      const dpr = Math.min(root.devicePixelRatio || 1, 2);
      this.canvas.width = w * dpr;
      this.canvas.height = h * dpr;
      const ctx = this.fallbackCtx;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const m = MOODS[this.mood] || MOODS.dusk;
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, m.sky);
      skyGrad.addColorStop(0.62, '#1A342B');
      skyGrad.addColorStop(1, m.waterCol);
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // Mountains silhouette
      ctx.fillStyle = 'rgba(20, 32, 38, 0.72)';
      ctx.beginPath();
      ctx.moveTo(0, h * 0.56);
      ctx.lineTo(w * 0.18, h * 0.24);
      ctx.lineTo(w * 0.38, h * 0.48);
      ctx.lineTo(w * 0.62, h * 0.18);
      ctx.lineTo(w * 0.85, h * 0.44);
      ctx.lineTo(w, h * 0.3);
      ctx.lineTo(w, h * 0.64);
      ctx.lineTo(0, h * 0.64);
      ctx.closePath();
      ctx.fill();

      this.fallbackHitBoxes = [];
      const list = this.units || [];
      const count = Math.max(1, list.length);
      list.forEach((u, idx) => {
        const cx = (w / (count + 1)) * (idx + 1);
        const cy = h * (0.58 + (idx % 2) * 0.08);
        const isSel = u.id === this.selectedUnitId;
        const isAvail = this.availabilityMap[u.id] !== false;

        // Cabin A-frame silhouette
        ctx.fillStyle = '#8C5835';
        ctx.beginPath();
        ctx.moveTo(cx - 42, cy);
        ctx.lineTo(cx, cy - 58);
        ctx.lineTo(cx + 42, cy);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = isSel ? '#E0B56E' : '#1F262A';
        ctx.lineWidth = isSel ? 3 : 2;
        ctx.stroke();

        // Warm glowing window
        ctx.fillStyle = m.winCol;
        ctx.fillRect(cx - 14, cy - 32, 28, 26);

        // Availability pill
        ctx.fillStyle = isAvail ? '#25A56A' : '#D4573B';
        ctx.beginPath();
        ctx.arc(cx, cy - 72, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#FFFFFF';
        ctx.font = 'bold 12px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(u.name, cx, cy + 20);

        this.fallbackHitBoxes.push({ unitId: u.id, x1: cx - 50, y1: cy - 80, x2: cx + 50, y2: cy + 30 });
      });
    }

    dispose() {
      this.disposed = true;
      if (this.rafId) cancelAnimationFrame(this.rafId);
      if (this._io) this._io.disconnect();
      if (this._onResize) root.removeEventListener('resize', this._onResize);
      if (this._onResize2d) root.removeEventListener('resize', this._onResize2d);
      if (this._onDown && this.canvas) this.canvas.removeEventListener('pointerdown', this._onDown);
      if (this._onUp && this.canvas) this.canvas.removeEventListener('pointerup', this._onUp);
      if (this._onClick2d && this.canvas) this.canvas.removeEventListener('click', this._onClick2d);
      if (this.renderer) this.renderer.dispose();
    }
  }

  RD.Resort3D = {
    Resort3DEngine,
  };
})(typeof window !== 'undefined' ? window : globalThis);
