import * as THREE from 'three';
import type { AvatarConfig, HouseName } from '../../types/campus';
import { createBeveledBoxGeometry, type StudioAssetCache } from './studioAssets';

const HOUSE_HEX: Record<string, string> = {
  Sapphire: '#2563EB',
  Gold: '#F59E0B',
  Crimson: '#EF4444',
  Emerald: '#10B981',
};

export interface ChibiAnimateOptions {
  isMoving: boolean;
  isSitting: boolean;
  isWaving: boolean;
  lowGravity: boolean;
  facingRad: number;
  scaleMultiplier?: number;
}

export interface ChibiRig {
  root: THREE.Group;
  headAnchor: THREE.Object3D;
  updateAvatar: (avatar: AvatarConfig, house: HouseName | string, isSelf?: boolean) => void;
  animate: (dt: number, elapsed: number, opts: ChibiAnimateOptions) => void;
  dispose: () => void;
}

export function createChibiRig(
  assets: StudioAssetCache,
  initialAvatar: AvatarConfig,
  house: HouseName | string,
  isSelf = false,
): ChibiRig {
  const root = new THREE.Group();
  const actorPivot = new THREE.Group();
  root.add(actorPivot);

  const headAnchor = new THREE.Object3D();
  headAnchor.position.set(0, 1.56, 0);
  root.add(headAnchor);

  // Soft grounded contact shadow
  const shadowGeo = assets.getGeometry('chibi_shadow_plane', () => new THREE.PlaneGeometry(0.95, 0.95));
  const shadowMat = assets.getMaterial(
    'chibi_shadow_mat',
    () =>
      new THREE.MeshBasicMaterial({
        map: assets.getContactShadowTexture(),
        transparent: true,
        depthWrite: false,
        opacity: 0.75,
      }),
  );
  const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.015;
  root.add(shadowMesh);

  let selfRing: THREE.Mesh | null = null;
  if (isSelf) {
    const ringGeo = assets.getGeometry('chibi_self_ring', () => new THREE.RingGeometry(0.42, 0.5, 28));
    const ringMat = assets.getMaterial(
      'chibi_self_ring_mat',
      () =>
        new THREE.MeshBasicMaterial({
          color: '#FBBF24',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.85,
          depthWrite: false,
        }),
    );
    selfRing = new THREE.Mesh(ringGeo, ringMat);
    selfRing.rotation.x = -Math.PI / 2;
    selfRing.position.y = 0.02;
    root.add(selfRing);
  }

  // Articulated Body Parts
  const bodyRoot = new THREE.Group();
  actorPivot.add(bodyRoot);

  const leftLegPivot = new THREE.Group();
  leftLegPivot.position.set(-0.12, 0.34, 0);
  const rightLegPivot = new THREE.Group();
  rightLegPivot.position.set(0.12, 0.34, 0);
  bodyRoot.add(leftLegPivot, rightLegPivot);

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, 0.34, 0);
  bodyRoot.add(torsoGroup);

  const leftArmPivot = new THREE.Group();
  leftArmPivot.position.set(-0.27, 0.72, 0);
  const rightArmPivot = new THREE.Group();
  rightArmPivot.position.set(0.27, 0.72, 0);
  bodyRoot.add(leftArmPivot, rightArmPivot);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.06, 0);
  bodyRoot.add(headGroup);

  const petGroup = new THREE.Group();
  petGroup.position.set(-0.62, 0.96, -0.1);
  actorPivot.add(petGroup);

  // Per-instance face material so blink & expression updates cleanly
  let currentAvatar = initialAvatar;
  let currentHouse = house;
  let isBlinking = false;
  let faceMeshMat: THREE.MeshStandardMaterial | null = null;

  const legGeo = assets.getGeometry('chibi_leg', () => createBeveledBoxGeometry(0.14, 0.26, 0.14, 0.035, true));
  const shoeGeo = assets.getGeometry('chibi_shoe', () => createBeveledBoxGeometry(0.17, 0.1, 0.24, 0.04, true));
  const armGeo = assets.getGeometry('chibi_arm', () => createBeveledBoxGeometry(0.12, 0.28, 0.12, 0.04, true));
  const handGeo = assets.getGeometry('chibi_hand', () => new THREE.SphereGeometry(0.068, 12, 10));
  const torsoGeo = assets.getGeometry('chibi_torso', () => createBeveledBoxGeometry(0.42, 0.42, 0.26, 0.07, false));
  const headGeo = assets.getGeometry('chibi_head', () => createBeveledBoxGeometry(0.58, 0.52, 0.54, 0.14, true));
  const facePlaneGeo = assets.getGeometry('chibi_face_plane', () => new THREE.PlaneGeometry(0.42, 0.4));

  const clearGroup = (g: THREE.Group) => {
    while (g.children.length > 0) g.remove(g.children[0]);
  };

  const buildParts = () => {
    clearGroup(leftLegPivot);
    clearGroup(rightLegPivot);
    clearGroup(torsoGroup);
    clearGroup(leftArmPivot);
    clearGroup(rightArmPivot);
    clearGroup(headGroup);
    clearGroup(petGroup);

    const av = currentAvatar;
    const outfitStyle = av.outfitStyle || 'uniform';
    const skinMat = assets.stdMaterial(av.skinTone || '#F1C27D', 0.62, 0.02);
    const pantsMat = assets.stdMaterial(outfitStyle === 'labcoat' ? '#334155' : '#1E293B', 0.78, 0.02);
    const shoeMat = assets.stdMaterial('#F8FAFC', 0.45, 0.05);
    const shoeSoleMat = assets.stdMaterial(HOUSE_HEX[currentHouse] || '#F59E0B', 0.55, 0.08);
    const primaryOutfitColor =
      outfitStyle === 'labcoat' ? '#F8FAFC' : av.uniformColor || '#0F2547';
    const torsoMat = assets.stdMaterial(primaryOutfitColor, 0.68, 0.04);
    const sleeveMat = assets.stdMaterial(
      outfitStyle === 'varsity' ? '#F1F5F9' : primaryOutfitColor,
      0.66,
      0.04,
    );
    const hairMat = assets.stdMaterial(av.hairColor || '#1E293B', 0.52, 0.08);
    const houseMat = assets.stdMaterial(HOUSE_HEX[currentHouse] || '#F59E0B', 0.48, 0.12);

    // Legs & Chunky Sneakers
    [leftLegPivot, rightLegPivot].forEach((lp) => {
      const leg = new THREE.Mesh(legGeo, pantsMat);
      leg.position.y = -0.14;
      leg.castShadow = true;
      const shoe = new THREE.Mesh(shoeGeo, shoeMat);
      shoe.position.set(0, -0.28, 0.04);
      shoe.castShadow = true;
      const sole = new THREE.Mesh(
        assets.getGeometry('chibi_sole', () => new THREE.BoxGeometry(0.175, 0.035, 0.245)),
        shoeSoleMat,
      );
      sole.position.set(0, -0.325, 0.04);
      lp.add(leg, shoe, sole);
    });

    // Torso
    const torso = new THREE.Mesh(torsoGeo, torsoMat);
    torso.castShadow = true;
    torso.receiveShadow = true;
    torsoGroup.add(torso);

    // Outfit Accents
    if (outfitStyle === 'uniform' || outfitStyle === 'varsity') {
      const collar = new THREE.Mesh(
        assets.getGeometry('chibi_collar', () => createBeveledBoxGeometry(0.24, 0.08, 0.27, 0.02, true)),
        assets.stdMaterial('#FFFFFF', 0.65, 0.02),
      );
      collar.position.set(0, 0.39, 0.01);
      const tie = new THREE.Mesh(
        assets.getGeometry('chibi_tie', () => createBeveledBoxGeometry(0.08, 0.22, 0.04, 0.01, false)),
        houseMat,
      );
      tie.position.set(0, 0.14, 0.135);
      torsoGroup.add(collar, tie);
    } else if (outfitStyle === 'labcoat') {
      const innerShirt = new THREE.Mesh(
        assets.getGeometry('chibi_inner_shirt', () => new THREE.BoxGeometry(0.16, 0.38, 0.03)),
        assets.stdMaterial(av.uniformColor || '#0EA5E9', 0.65, 0.05),
      );
      innerShirt.position.set(0, 0.21, 0.125);
      const badge = new THREE.Mesh(
        assets.getGeometry('chibi_badge', () => new THREE.BoxGeometry(0.07, 0.05, 0.02)),
        houseMat,
      );
      badge.position.set(0.11, 0.28, 0.135);
      torsoGroup.add(innerShirt, badge);
    } else if (outfitStyle === 'hoodie') {
      const pocket = new THREE.Mesh(
        assets.getGeometry('chibi_pocket', () => createBeveledBoxGeometry(0.26, 0.12, 0.05, 0.02, false)),
        houseMat,
      );
      pocket.position.set(0, 0.06, 0.13);
      const hoodRim = new THREE.Mesh(
        assets.getGeometry('chibi_hood_rim', () => new THREE.TorusGeometry(0.18, 0.05, 8, 18)),
        torsoMat,
      );
      hoodRim.rotation.x = Math.PI / 2;
      hoodRim.position.set(0, 0.41, -0.04);
      torsoGroup.add(pocket, hoodRim);
    }

    // Accessories on Torso
    if (av.accessory === 'acc_backpack') {
      const pack = new THREE.Mesh(
        assets.getGeometry('chibi_backpack', () => createBeveledBoxGeometry(0.32, 0.34, 0.16, 0.05, false)),
        assets.stdMaterial('#2563EB', 0.62, 0.06),
      );
      pack.position.set(0, 0.06, -0.18);
      pack.castShadow = true;
      torsoGroup.add(pack);
    } else if (av.accessory === 'acc_cape') {
      const cape = new THREE.Mesh(
        assets.getGeometry('chibi_cape', () => createBeveledBoxGeometry(0.46, 0.44, 0.05, 0.02, false)),
        assets.stdMaterial('#DC2626', 0.72, 0.04),
      );
      cape.position.set(0, -0.02, -0.16);
      cape.rotation.x = 0.16;
      cape.castShadow = true;
      torsoGroup.add(cape);
    }

    // Arms & Hands
    [leftArmPivot, rightArmPivot].forEach((ap) => {
      const arm = new THREE.Mesh(armGeo, sleeveMat);
      arm.position.y = -0.13;
      arm.castShadow = true;
      const hand = new THREE.Mesh(handGeo, skinMat);
      hand.position.y = -0.29;
      hand.castShadow = true;
      ap.add(arm, hand);
    });

    // Chibi Head + Dynamic Face Decal
    const head = new THREE.Mesh(headGeo, skinMat);
    head.castShadow = true;
    head.receiveShadow = true;
    headGroup.add(head);

    const earGeo = assets.getGeometry('chibi_ear', () => new THREE.SphereGeometry(0.065, 10, 8));
    const earL = new THREE.Mesh(earGeo, skinMat);
    earL.position.set(-0.29, -0.02, 0);
    const earR = new THREE.Mesh(earGeo, skinMat);
    earR.position.set(0.29, -0.02, 0);
    headGroup.add(earL, earR);

    const faceTex = assets.getChibiFaceTexture(av.skinTone || '#F1C27D', av.eyeStyle || 'classic', isBlinking);
    faceMeshMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.65,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const facePlane = new THREE.Mesh(facePlaneGeo, faceMeshMat);
    facePlane.position.set(0, -0.02, 0.272);
    headGroup.add(facePlane);

    // Layered Hairstyles
    const hairCap = new THREE.Mesh(
      assets.getGeometry('hair_cap', () => createBeveledBoxGeometry(0.62, 0.2, 0.58, 0.09, true)),
      hairMat,
    );
    hairCap.position.set(0, 0.21, -0.02);
    hairCap.castShadow = true;
    headGroup.add(hairCap);

    const backHair = new THREE.Mesh(
      assets.getGeometry('hair_back', () => createBeveledBoxGeometry(0.6, 0.42, 0.16, 0.06, true)),
      hairMat,
    );
    backHair.position.set(0, 0.03, -0.24);
    headGroup.add(backHair);

    if (av.hairStyle === 'bob' || av.hairStyle === 'wavy') {
      const sideH = av.hairStyle === 'wavy' ? 0.44 : 0.36;
      const sideGeo = assets.getGeometry(`hair_side_${av.hairStyle}`, () =>
        createBeveledBoxGeometry(0.12, sideH, 0.28, 0.04, true),
      );
      const sL = new THREE.Mesh(sideGeo, hairMat);
      sL.position.set(-0.28, -0.02, -0.03);
      const sR = new THREE.Mesh(sideGeo, hairMat);
      sR.position.set(0.28, -0.02, -0.03);
      headGroup.add(sL, sR);
    } else if (av.hairStyle === 'ponytail') {
      const tail = new THREE.Mesh(
        assets.getGeometry('hair_ponytail', () => createBeveledBoxGeometry(0.18, 0.42, 0.18, 0.07, true)),
        hairMat,
      );
      tail.position.set(0, 0.04, -0.36);
      tail.rotation.x = 0.25;
      headGroup.add(tail);
    } else if (av.hairStyle === 'spiky') {
      const spikeGeo = assets.getGeometry('hair_spike', () => new THREE.ConeGeometry(0.085, 0.22, 6));
      [
        [-0.16, 0.35, 0.05, 0.25],
        [0, 0.38, 0.08, 0],
        [0.16, 0.35, 0.05, -0.25],
        [-0.1, 0.34, -0.1, 0.15],
        [0.1, 0.34, -0.1, -0.15],
      ].forEach(([sx, sy, sz, rz]) => {
        const sp = new THREE.Mesh(spikeGeo, hairMat);
        sp.position.set(sx, sy, sz);
        sp.rotation.z = rz;
        headGroup.add(sp);
      });
    } else if (av.hairStyle === 'curly') {
      const puffGeo = assets.getGeometry('hair_puff', () => new THREE.SphereGeometry(0.12, 10, 8));
      [
        [-0.22, 0.25, 0.12],
        [0, 0.29, 0.14],
        [0.22, 0.25, 0.12],
        [-0.28, 0.1, 0],
        [0.28, 0.1, 0],
      ].forEach(([px, py, pz]) => {
        const puff = new THREE.Mesh(puffGeo, hairMat);
        puff.position.set(px, py, pz);
        headGroup.add(puff);
      });
    } else if (av.hairStyle === 'twin_buns') {
      const bunGeo = assets.getGeometry('hair_bun', () => new THREE.SphereGeometry(0.14, 12, 10));
      const bL = new THREE.Mesh(bunGeo, hairMat);
      bL.position.set(-0.27, 0.31, -0.02);
      const bR = new THREE.Mesh(bunGeo, hairMat);
      bR.position.set(0.27, 0.31, -0.02);
      headGroup.add(bL, bR);
    }

    // Glasses Accessory
    if (av.accessory === 'acc_glasses') {
      const frameMat = assets.stdMaterial('#1E293B', 0.35, 0.5);
      const lensMat = assets.getMaterial(
        'glasses_lens',
        () =>
          new THREE.MeshPhysicalMaterial({
            color: '#BAE6FD',
            transparent: true,
            opacity: 0.4,
            roughness: 0.1,
            metalness: 0.1,
          }),
      );
      const ringGeo = assets.getGeometry('glasses_ring', () => new THREE.TorusGeometry(0.085, 0.015, 6, 14));
      const lensGeo = assets.getGeometry('glasses_lens_disk', () => new THREE.CircleGeometry(0.075, 12));
      [-0.12, 0.12].forEach((gx) => {
        const fr = new THREE.Mesh(ringGeo, frameMat);
        fr.position.set(gx, -0.01, 0.285);
        const ln = new THREE.Mesh(lensGeo, lensMat);
        ln.position.set(gx, -0.01, 0.282);
        headGroup.add(fr, ln);
      });
    }

    // Hats
    if (av.hat === 'hat_varsity') {
      const dome = new THREE.Mesh(
        assets.getGeometry('hat_cap_dome', () => createBeveledBoxGeometry(0.6, 0.18, 0.56, 0.08, false)),
        assets.stdMaterial('#0F2547', 0.6, 0.05),
      );
      dome.position.set(0, 0.26, -0.02);
      const brim = new THREE.Mesh(
        assets.getGeometry('hat_cap_brim', () => createBeveledBoxGeometry(0.42, 0.05, 0.26, 0.02, false)),
        assets.stdMaterial('#F59E0B', 0.45, 0.12),
      );
      brim.position.set(0, 0.24, 0.31);
      headGroup.add(dome, brim);
    } else if (av.hat === 'hat_grad') {
      const board = new THREE.Mesh(
        assets.getGeometry('hat_grad_board', () => createBeveledBoxGeometry(0.74, 0.06, 0.74, 0.02, true)),
        assets.stdMaterial('#1E293B', 0.55, 0.05),
      );
      board.position.set(0, 0.34, 0);
      board.rotation.y = Math.PI / 4;
      const tassel = new THREE.Mesh(
        assets.getGeometry('hat_grad_tassel', () => new THREE.CylinderGeometry(0.02, 0.035, 0.22, 8)),
        assets.stdMaterial('#F59E0B', 0.4, 0.4),
      );
      tassel.position.set(0.32, 0.24, 0.18);
      headGroup.add(board, tassel);
    } else if (av.hat === 'hat_crown') {
      const goldMat = assets.stdMaterial('#F59E0B', 0.22, 0.85);
      const base = new THREE.Mesh(
        assets.getGeometry('hat_crown_base', () => new THREE.CylinderGeometry(0.22, 0.2, 0.1, 12)),
        goldMat,
      );
      base.position.set(0, 0.32, 0);
      headGroup.add(base);
      const tipGeo = assets.getGeometry('hat_crown_tip', () => new THREE.ConeGeometry(0.05, 0.14, 5));
      for (let i = 0; i < 5; i++) {
        const ang = (i / 5) * Math.PI * 2;
        const tip = new THREE.Mesh(tipGeo, goldMat);
        tip.position.set(Math.cos(ang) * 0.17, 0.41, Math.sin(ang) * 0.17);
        headGroup.add(tip);
      }
    }

    // Hovering Companion Pet
    if (av.pet === 'pet_robo') {
      const body = new THREE.Mesh(
        assets.getGeometry('pet_robo_body', () => createBeveledBoxGeometry(0.26, 0.24, 0.24, 0.06, true)),
        assets.stdMaterial('#0EA5E9', 0.35, 0.45),
      );
      const visor = new THREE.Mesh(
        assets.getGeometry('pet_robo_visor', () => new THREE.BoxGeometry(0.2, 0.08, 0.04)),
        assets.getMaterial(
          'pet_robo_glow',
          () => new THREE.MeshStandardMaterial({ color: '#E0F2FE', emissive: '#38BDF8', emissiveIntensity: 1.4 }),
        ),
      );
      visor.position.set(0, 0.02, 0.12);
      const ant = new THREE.Mesh(
        assets.getGeometry('pet_robo_ant', () => new THREE.CylinderGeometry(0.015, 0.015, 0.12, 6)),
        assets.stdMaterial('#CBD5E1', 0.3, 0.8),
      );
      ant.position.set(0, 0.17, 0);
      petGroup.add(body, visor, ant);
    } else if (av.pet === 'pet_owl') {
      const body = new THREE.Mesh(
        assets.getGeometry('pet_owl_body', () => new THREE.SphereGeometry(0.15, 12, 10)),
        assets.stdMaterial('#92400E', 0.72, 0.05),
      );
      body.scale.set(1, 1.18, 0.92);
      const belly = new THREE.Mesh(
        assets.getGeometry('pet_owl_belly', () => new THREE.SphereGeometry(0.1, 10, 8)),
        assets.stdMaterial('#FEF3C7', 0.8, 0.02),
      );
      belly.position.set(0, -0.02, 0.08);
      const beak = new THREE.Mesh(
        assets.getGeometry('pet_owl_beak', () => new THREE.ConeGeometry(0.035, 0.07, 4)),
        assets.stdMaterial('#F59E0B', 0.45, 0.1),
      );
      beak.rotation.x = Math.PI / 2;
      beak.position.set(0, 0.03, 0.16);
      petGroup.add(body, belly, beak);
    }
  };

  buildParts();

  let curFacing = 0;

  return {
    root,
    headAnchor,
    updateAvatar(avatar, nextHouse, nextIsSelf) {
      currentAvatar = avatar;
      currentHouse = nextHouse;
      if (typeof nextIsSelf === 'boolean' && selfRing) {
        selfRing.visible = nextIsSelf;
      }
      faceMeshMat?.dispose();
      faceMeshMat = null;
      buildParts();
    },
    animate(dt, elapsed, opts) {
      const s = opts.scaleMultiplier || 1;
      actorPivot.scale.setScalar(s);
      shadowMesh.scale.setScalar(s);
      headAnchor.position.y = 1.56 * s;

      // Smooth angular wrap for facing direction
      let diff = opts.facingRad - curFacing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      curFacing += diff * Math.min(1, dt * 14);
      bodyRoot.rotation.y = curFacing;

      // Natural blinking every ~3.5s
      const blinkNow = ((elapsed + Math.abs(root.position.x * 0.27)) % 3.5) > 3.36;
      if (blinkNow !== isBlinking && faceMeshMat) {
        isBlinking = blinkNow;
        faceMeshMat.map = assets.getChibiFaceTexture(
          currentAvatar.skinTone || '#F1C27D',
          currentAvatar.eyeStyle || 'classic',
          isBlinking,
        );
        faceMeshMat.needsUpdate = true;
      }

      const walkCycle = opts.isMoving && !opts.isSitting ? Math.sin(elapsed * 13) : 0;
      const bounceY = opts.isMoving && !opts.isSitting
        ? Math.abs(Math.cos(elapsed * 13)) * 0.08
        : Math.sin(elapsed * 2.4 + root.position.x) * 0.015;
      const gravY = opts.lowGravity ? Math.abs(Math.sin(elapsed * 3.5 + root.position.x)) * 0.45 : 0;
      const sitDrop = opts.isSitting ? -0.18 : 0;

      bodyRoot.position.y = bounceY + gravY + sitDrop;

      if (opts.isSitting) {
        leftLegPivot.rotation.x = -Math.PI * 0.42;
        rightLegPivot.rotation.x = -Math.PI * 0.42;
      } else {
        leftLegPivot.rotation.x = walkCycle * 0.62;
        rightLegPivot.rotation.x = -walkCycle * 0.62;
      }

      leftArmPivot.rotation.x = opts.isSitting ? -0.2 : -walkCycle * 0.55;
      if (opts.isWaving) {
        rightArmPivot.rotation.x = -2.2;
        rightArmPivot.rotation.z = -0.35 + Math.sin(elapsed * 16) * 0.35;
      } else {
        rightArmPivot.rotation.z = 0;
        rightArmPivot.rotation.x = opts.isSitting ? -0.2 : walkCycle * 0.55;
      }

      if (petGroup.children.length > 0) {
        petGroup.position.y = 0.96 + Math.sin(elapsed * 4.5) * 0.09;
        petGroup.rotation.y = elapsed * 0.8;
      }
      if (selfRing) {
        const pulse = 1 + Math.sin(elapsed * 4) * 0.05;
        selfRing.scale.setScalar(pulse);
      }
    },
    dispose() {
      faceMeshMat?.dispose();
      faceMeshMat = null;
    },
  };
}
