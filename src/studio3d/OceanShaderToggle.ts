import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

export function createSeamlessWaveNormalTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const nx = Math.sin(u * 3 + v * 2) * 0.35 + Math.cos(u * 7 - v * 5) * 0.22;
      const ny = Math.cos(v * 4 - u * 2) * 0.35 + Math.sin(v * 8 + u * 6) * 0.22;
      const nz = Math.sqrt(Math.max(0.2, 1.0 - nx * nx - ny * ny));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

export interface StudioEnvironmentBuild {
  envGroup: THREE.Group;
  water: Water | null;
  tick: (dtSec: number) => void;
}

/**
 * Stüdyo 3B Zemin Anahtarı:
 * Varsayılan mat koyu lacivert-gri mühendislik stüdyo zemini (`#0E1822`) veya
 * isteğe bağlı Three.js Water & Sky yansımalı okyanus yüzeyi (`y = 0`).
 */
export function buildStudioEnvironmentMode(params: {
  scene: THREE.Scene;
  pmremGen: THREE.PMREMGenerator;
  loaMeters: number;
  oceanMode: boolean;
}): StudioEnvironmentBuild {
  const envGroup = new THREE.Group();
  envGroup.name = params.oceanMode ? 'OceanWaterSkyEnv' : 'MatteCadStudioEnv';

  if (params.oceanMode) {
    const sky = new Sky();
    sky.scale.setScalar(4000);
    envGroup.add(sky);

    const sun = new THREE.Vector3();
    sun.setFromSphericalCoords(1, THREE.MathUtils.degToRad(74), THREE.MathUtils.degToRad(148));
    const u = sky.material.uniforms;
    u['turbidity'].value = 6.5;
    u['rayleigh'].value = 1.9;
    u['mieCoefficient'].value = 0.005;
    u['mieDirectionalG'].value = 0.78;
    u['sunPosition'].value.copy(sun);

    const envScene = new THREE.Scene();
    envScene.add(sky.clone());
    params.scene.environment = params.pmremGen.fromScene(envScene).texture;
    params.scene.fog = null;

    const water = new Water(new THREE.PlaneGeometry(3600, 3600), {
      textureWidth: 512,
      textureHeight: 512,
      waterNormals: createSeamlessWaveNormalTexture(),
      sunDirection: sun.clone().normalize(),
      sunColor: 0xe5ce9f,
      waterColor: 0x05243b,
      distortionScale: 2.5,
      fog: false,
    });
    water.rotation.x = -Math.PI / 2;
    water.position.y = 0;
    envGroup.add(water);

    return {
      envGroup,
      water,
      tick: (dtSec: number) => {
        water.material.uniforms['time'].value += dtSec;
      },
    };
  }

  const roomEnv = new RoomEnvironment();
  params.scene.environment = params.pmremGen.fromScene(roomEnv, 0.04).texture;
  params.scene.fog = new THREE.FogExp2('#0B131B', 0.003);

  const floorRadius = Math.max(90, params.loaMeters * 2.8);
  const floorMesh = new THREE.Mesh(
    new THREE.CircleGeometry(floorRadius, 96),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#0E1822'),
      roughness: 0.86,
      metalness: 0.14,
    })
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = 0;
  envGroup.add(floorMesh);

  for (const r of [params.loaMeters * 0.5, params.loaMeters * 0.85, params.loaMeters * 1.35]) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.08, r + 0.08, 96),
      new THREE.MeshBasicMaterial({
        color: '#B4996F',
        transparent: true,
        opacity: 0.24,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    envGroup.add(ring);
  }

  const keyLight = new THREE.DirectionalLight('#FFF6E5', 2.1);
  keyLight.position.set(params.loaMeters, params.loaMeters * 0.9, params.loaMeters * 0.7);
  envGroup.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#0C539B', 1.25);
  rimLight.position.set(-params.loaMeters, params.loaMeters * 0.5, -params.loaMeters);
  envGroup.add(rimLight);

  return {
    envGroup,
    water: null,
    tick: () => {},
  };
}
