import * as THREE from 'three';
import type { CampusProp, CampusWall } from '../../types/campus';
import { createBeveledBoxGeometry, type StudioAssetCache } from './studioAssets';

export interface InteractiveProp3DDesc {
  id: string;
  kind: 'sit' | 'hoop' | 'board' | 'locker' | 'fountain' | 'piano' | 'canteen';
  label: string;
  x: number;
  z: number;
  seatX?: number;
  seatZ?: number;
  seatDir?: 'up' | 'down' | 'left' | 'right';
  reach?: number;
}

export function buildCustomWall3D(assets: StudioAssetCache, wall: CampusWall): THREE.Group {
  const group = new THREE.Group();
  const dx = wall.x2 - wall.x1;
  const dz = wall.y2 - wall.y1;
  const len = Math.hypot(dx, dz);
  if (len < 0.08) return group;

  const angle = Math.atan2(dz, dx);
  const thick = Math.max(0.22, wall.thickness || 0.3);
  const wallH = wall.style === 'safety_barrier' ? 0.95 : wall.style === 'partition' ? 1.55 : 2.15;

  const createSegment = (segLen: number, midOffset: number) => {
    const segGroup = new THREE.Group();
    if (wall.style === 'glass') {
      const baseCurb = new THREE.Mesh(
        createBeveledBoxGeometry(segLen, 0.35, thick + 0.04, 0.03),
        assets.stdMaterial('#334155', 0.45, 0.4),
      );
      const glassMat = assets.getMaterial(
        'wall_glass_mat',
        () =>
          new THREE.MeshPhysicalMaterial({
            color: '#BAE6FD',
            transparent: true,
            opacity: 0.42,
            roughness: 0.12,
            metalness: 0.1,
          }),
      );
      const pane = new THREE.Mesh(new THREE.BoxGeometry(segLen - 0.06, wallH - 0.45, thick * 0.45), glassMat);
      pane.position.y = 0.35 + (wallH - 0.45) / 2;
      const topRail = new THREE.Mesh(
        new THREE.BoxGeometry(segLen, 0.09, thick + 0.04),
        assets.stdMaterial('#0284C7', 0.35, 0.6),
      );
      topRail.position.y = wallH - 0.045;
      segGroup.add(baseCurb, pane, topRail);
    } else if (wall.style === 'safety_barrier') {
      const railMat = assets.stdMaterial('#F59E0B', 0.45, 0.25, assets.getHazardStripeTexture());
      const postMat = assets.stdMaterial('#1E293B', 0.4, 0.6);
      const railTop = new THREE.Mesh(createBeveledBoxGeometry(segLen, 0.18, thick * 0.7, 0.03), railMat);
      railTop.position.y = 0.72;
      railTop.castShadow = true;
      const railMid = new THREE.Mesh(createBeveledBoxGeometry(segLen, 0.14, thick * 0.6, 0.02), railMat);
      railMid.position.y = 0.36;
      segGroup.add(railTop, railMid);
      const posts = Math.max(2, Math.ceil(segLen / 1.5) + 1);
      for (let i = 0; i < posts; i++) {
        const px = -segLen / 2 + (segLen * i) / (posts - 1);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 8), postMat);
        post.position.set(px, 0.45, 0);
        post.castShadow = true;
        segGroup.add(post);
      }
    } else {
      const color = wall.style === 'partition' ? '#CBD5E1' : '#E2E8F0';
      const trimColor = wall.style === 'partition' ? '#64748B' : '#475569';
      const body = new THREE.Mesh(
        createBeveledBoxGeometry(segLen, wallH, thick, 0.035),
        assets.stdMaterial(color, 0.72, 0.05),
      );
      body.castShadow = true;
      body.receiveShadow = true;
      const cap = new THREE.Mesh(
        new THREE.BoxGeometry(segLen + 0.02, 0.08, thick + 0.04),
        assets.stdMaterial(trimColor, 0.55, 0.15),
      );
      cap.position.y = wallH + 0.02;
      segGroup.add(body, cap);
    }

    segGroup.position.set(
      wall.x1 + Math.cos(angle) * midOffset,
      0,
      wall.y1 + Math.sin(angle) * midOffset,
    );
    segGroup.rotation.y = -angle;
    group.add(segGroup);
  };

  if (wall.hasDoor && len >= 2.0) {
    const gap = Math.min(len * 0.36, 1.25);
    const sideLen = (len - gap) / 2;
    if (sideLen > 0.15) {
      createSegment(sideLen, sideLen / 2);
      createSegment(sideLen, len - sideLen / 2);
    }
    // Warm amber doorway threshold & overhead lintel
    const lintel = new THREE.Mesh(
      new THREE.BoxGeometry(gap + 0.16, 0.18, thick + 0.06),
      assets.stdMaterial('#D97706', 0.45, 0.25),
    );
    lintel.position.set(wall.x1 + dx / 2, wallH - 0.1, wall.y1 + dz / 2);
    lintel.rotation.y = -angle;
    group.add(lintel);
  } else {
    createSegment(len, len / 2);
  }

  return group;
}

export function buildCampusFixture3D(assets: StudioAssetCache, prop: CampusProp): THREE.Group {
  const group = new THREE.Group();
  const w = Math.max(0.55, prop.w);
  const d = Math.max(0.55, prop.h);
  const cx = prop.x + prop.w / 2;
  const cz = prop.y + prop.h / 2;

  const box = (bw: number, bh: number, bd: number, color: string, rough = 0.55, metal = 0.1) =>
    new THREE.Mesh(createBeveledBoxGeometry(bw, bh, bd, Math.min(0.05, Math.min(bw, bh, bd) * 0.2)), assets.stdMaterial(color, rough, metal));

  switch (prop.type) {
    case 'fire_extinguisher': {
      const stand = box(0.45, 0.08, 0.45, '#E2E8F0', 0.5, 0.2);
      const tank = new THREE.Mesh(
        new THREE.CylinderGeometry(0.16, 0.16, 0.72, 14),
        assets.stdMaterial('#DC2626', 0.35, 0.25),
      );
      tank.position.y = 0.44;
      tank.castShadow = true;
      const valve = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.07, 0.14, 10),
        assets.stdMaterial('#FACC15', 0.3, 0.8),
      );
      valve.position.y = 0.85;
      const nozzle = box(0.16, 0.06, 0.06, '#0F172A', 0.7, 0.1);
      nozzle.position.set(0.12, 0.82, 0);
      group.add(stand, tank, valve, nozzle);
      break;
    }
    case 'fire_alarm': {
      const post = box(0.24, 1.15, 0.24, '#334155', 0.5, 0.4);
      const boxRed = box(0.32, 0.34, 0.26, '#DC2626', 0.35, 0.2);
      boxRed.position.set(0, 0.85, 0.04);
      const strobe = new THREE.Mesh(
        new THREE.SphereGeometry(0.09, 10, 8),
        assets.getMaterial(
          'alarm_strobe',
          () => new THREE.MeshStandardMaterial({ color: '#FDE047', emissive: '#F59E0B', emissiveIntensity: 1.4 }),
        ),
      );
      strobe.position.set(0, 1.22, 0.04);
      group.add(post, boxRed, strobe);
      break;
    }
    case 'fire_hose': {
      const cab = box(w * 0.86, 1.25, d * 0.68, '#B91C1C', 0.4, 0.3);
      cab.castShadow = true;
      const glass = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.62, 0.68, 0.04),
        assets.stdMaterial('#BAE6FD', 0.15, 0.2),
      );
      glass.position.set(0, 0.75, d * 0.34);
      const reel = new THREE.Mesh(
        new THREE.TorusGeometry(0.22, 0.06, 8, 16),
        assets.stdMaterial('#EF4444', 0.4, 0.2),
      );
      reel.position.set(0, 0.74, d * 0.37);
      group.add(cab, glass, reel);
      break;
    }
    case 'emergency_exit': {
      const archL = box(0.12, 1.85, 0.22, '#065F46', 0.45, 0.2);
      archL.position.set(-w * 0.42, 0, 0);
      const archR = box(0.12, 1.85, 0.22, '#065F46', 0.45, 0.2);
      archR.position.set(w * 0.42, 0, 0);
      const sign = new THREE.Mesh(
        createBeveledBoxGeometry(w * 0.92, 0.36, 0.22, 0.04),
        assets.getMaterial(
          'exit_glow',
          () => new THREE.MeshStandardMaterial({ color: '#10B981', emissive: '#059669', emissiveIntensity: 1.5 }),
        ),
      );
      sign.position.set(0, 1.65, 0);
      group.add(archL, archR, sign);
      break;
    }
    case 'sprinkler_panel': {
      const cab = box(w * 0.85, 1.45, d * 0.65, '#DC2626', 0.42, 0.35);
      cab.castShadow = true;
      const pipe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 1.75, 10),
        assets.stdMaterial('#E2E8F0', 0.25, 0.85),
      );
      pipe.position.set(-w * 0.25, 0.88, d * 0.28);
      const gauge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.11, 0.11, 0.06, 12),
        assets.stdMaterial('#FFFFFF', 0.3, 0.2),
      );
      gauge.rotation.x = Math.PI / 2;
      gauge.position.set(0.12, 1.05, d * 0.34);
      group.add(cab, pipe, gauge);
      break;
    }
    case 'first_aid': {
      const cab = box(w * 0.8, 1.15, d * 0.62, '#FFFFFF', 0.45, 0.1);
      cab.castShadow = true;
      const crossH = box(0.38, 0.12, 0.06, '#EF4444', 0.4, 0.05);
      crossH.position.set(0, 0.72, d * 0.32);
      const crossV = box(0.12, 0.38, 0.06, '#EF4444', 0.4, 0.05);
      crossV.position.set(0, 0.59, d * 0.32);
      group.add(cab, crossH, crossV);
      break;
    }
    case 'lab_bench': {
      const base = box(w * 0.94, 0.78, d * 0.88, '#334155', 0.6, 0.2);
      base.castShadow = true;
      base.receiveShadow = true;
      const top = box(w * 0.98, 0.1, d * 0.94, '#0F172A', 0.35, 0.35);
      top.position.y = 0.78;
      top.castShadow = true;
      const sink = box(w * 0.24, 0.05, d * 0.55, '#94A3B8', 0.25, 0.85);
      sink.position.set(-w * 0.28, 0.86, 0);
      const flask1 = new THREE.Mesh(
        new THREE.ConeGeometry(0.11, 0.26, 10),
        assets.getMaterial(
          'flask_cyan',
          () => new THREE.MeshStandardMaterial({ color: '#06B6D4', emissive: '#0891B2', emissiveIntensity: 0.65, roughness: 0.15 }),
        ),
      );
      flask1.position.set(w * 0.15, 1.0, 0.08);
      const flask2 = new THREE.Mesh(
        new THREE.ConeGeometry(0.09, 0.22, 10),
        assets.getMaterial(
          'flask_green',
          () => new THREE.MeshStandardMaterial({ color: '#10B981', emissive: '#059669', emissiveIntensity: 0.65, roughness: 0.15 }),
        ),
      );
      flask2.position.set(w * 0.32, 0.98, -0.08);
      group.add(base, top, sink, flask1, flask2);
      break;
    }
    case 'fume_hood': {
      const cabinet = box(w * 0.92, 0.82, d * 0.86, '#CBD5E1', 0.5, 0.25);
      cabinet.castShadow = true;
      const chamber = box(w * 0.9, 1.15, d * 0.82, '#E2E8F0', 0.45, 0.3);
      chamber.position.y = 0.82;
      chamber.castShadow = true;
      const sash = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.78, 0.88, 0.05),
        assets.getMaterial(
          'hood_glass',
          () => new THREE.MeshPhysicalMaterial({ color: '#38BDF8', transparent: true, opacity: 0.45, roughness: 0.1 }),
        ),
      );
      sash.position.set(0, 1.38, d * 0.41);
      const duct = new THREE.Mesh(
        new THREE.CylinderGeometry(0.18, 0.2, 0.45, 12),
        assets.stdMaterial('#94A3B8', 0.3, 0.75),
      );
      duct.position.set(0, 2.15, -0.05);
      group.add(cabinet, chamber, sash, duct);
      break;
    }
    case 'microscope_desk': {
      const desk = box(w * 0.92, 0.74, d * 0.85, '#B45309', 0.6, 0.05);
      desk.castShadow = true;
      const scopeBase = box(0.24, 0.08, 0.28, '#F8FAFC', 0.35, 0.4);
      scopeBase.position.set(-0.08, 0.75, 0);
      const scopeArm = box(0.08, 0.32, 0.08, '#1E293B', 0.3, 0.7);
      scopeArm.position.set(-0.08, 0.82, -0.06);
      const eyepiece = new THREE.Mesh(
        new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8),
        assets.stdMaterial('#0EA5E9', 0.25, 0.7),
      );
      eyepiece.position.set(-0.08, 1.14, 0.02);
      eyepiece.rotation.x = 0.4;
      group.add(desk, scopeBase, scopeArm, eyepiece);
      break;
    }
    case 'safety_shower': {
      const pan = new THREE.Mesh(
        new THREE.CylinderGeometry(0.5, 0.54, 0.08, 16),
        assets.stdMaterial('#FACC15', 0.5, 0.1),
      );
      pan.position.y = 0.04;
      const pole = new THREE.Mesh(
        new THREE.CylinderGeometry(0.06, 0.06, 1.95, 10),
        assets.stdMaterial('#15803D', 0.35, 0.5),
      );
      pole.position.set(-0.22, 0.98, -0.2);
      pole.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.16, 12),
        assets.stdMaterial('#FACC15', 0.3, 0.7),
      );
      head.position.set(0.05, 1.9, 0.05);
      group.add(pan, pole, head);
      break;
    }
    case 'robotics_table': {
      const bench = box(w * 0.94, 0.76, d * 0.88, '#1E3A8A', 0.5, 0.25);
      bench.castShadow = true;
      const mat = box(w * 0.84, 0.04, d * 0.76, '#0F172A', 0.75, 0.1);
      mat.position.y = 0.76;
      const rover = box(0.38, 0.2, 0.32, '#F59E0B', 0.35, 0.5);
      rover.position.set(-0.15, 0.81, 0);
      const arm = box(0.09, 0.34, 0.09, '#38BDF8', 0.3, 0.7);
      arm.position.set(0.24, 0.81, 0);
      arm.rotation.z = -0.35;
      group.add(bench, mat, rover, arm);
      break;
    }
    case 'chem_cabinet': {
      const cab = box(w * 0.9, 1.55, d * 0.82, '#FACC15', 0.45, 0.25);
      cab.castShadow = true;
      const diamond = box(0.26, 0.26, 0.06, '#DC2626', 0.4, 0.1);
      diamond.position.set(0, 0.95, d * 0.42);
      diamond.rotation.z = Math.PI / 4;
      group.add(cab, diamond);
      break;
    }
    case 'pc_station':
    case 'student_desk':
    case 'teacher_desk': {
      const topColor = prop.type === 'pc_station' ? '#334155' : prop.type === 'teacher_desk' ? '#78350F' : '#D9A773';
      const legMat = assets.stdMaterial('#1E293B', 0.5, 0.6);
      const deskTop = box(w * 0.92, 0.1, d * 0.76, topColor, 0.55, 0.08);
      deskTop.position.y = 0.66;
      deskTop.castShadow = true;
      deskTop.receiveShadow = true;
      [
        [-w * 0.4, -d * 0.3],
        [w * 0.4, -d * 0.3],
        [-w * 0.4, d * 0.3],
        [w * 0.4, d * 0.3],
      ].forEach(([lx, lz]) => {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.66, 0.09), legMat);
        leg.position.set(lx, 0.33, lz);
        leg.castShadow = true;
        group.add(leg);
      });
      const monitor = box(Math.min(0.75, w * 0.45), 0.36, 0.06, '#0F172A', 0.3, 0.4);
      monitor.position.set(0, 0.78, -d * 0.18);
      const screen = new THREE.Mesh(
        new THREE.PlaneGeometry(Math.min(0.66, w * 0.4), 0.28),
        assets.getMaterial(
          'pc_screen_glow',
          () => new THREE.MeshStandardMaterial({ color: '#7DD3FC', emissive: '#0284C7', emissiveIntensity: 0.9 }),
        ),
      );
      screen.position.set(0, 0.96, -d * 0.145);
      // Tuck chair
      const chair = box(0.45, 0.42, 0.42, '#0F2547', 0.65, 0.1);
      chair.position.set(0, 0, d * 0.32);
      group.add(deskTop, monitor, screen, chair);
      break;
    }
    case 'whiteboard': {
      const frame = box(w * 0.95, 1.25, 0.14, '#334155', 0.45, 0.35);
      frame.position.y = 0.55;
      frame.castShadow = true;
      const board = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.88, 1.05),
        assets.stdMaterial('#FFFFFF', 0.35, 0.02, assets.getWhiteboardTexture('HHCA Class Notes')),
      );
      board.position.set(0, 1.17, 0.08);
      group.add(frame, board);
      break;
    }
    case 'bookshelf': {
      const shelf = box(w * 0.94, 1.65, d * 0.85, '#78350F', 0.72, 0.04);
      shelf.castShadow = true;
      const colors = ['#EF4444', '#3B82F6', '#F59E0B', '#10B981', '#8B5CF6'];
      for (let row = 0; row < 2; row++) {
        const count = Math.max(3, Math.floor(w * 3));
        for (let i = 0; i < count; i++) {
          const bk = box(0.18, 0.36, d * 0.55, colors[(i + row) % colors.length], 0.6, 0.05);
          bk.position.set(-w * 0.36 + (i / Math.max(1, count - 1)) * (w * 0.72), 0.45 + row * 0.55, d * 0.12);
          group.add(bk);
        }
      }
      group.add(shelf);
      break;
    }
    case 'reading_table': {
      const top = box(w * 0.94, 0.12, d * 0.88, '#B45309', 0.58, 0.05);
      top.position.y = 0.64;
      top.castShadow = true;
      const ped = box(w * 0.45, 0.64, d * 0.45, '#78350F', 0.65, 0.05);
      group.add(top, ped);
      break;
    }
    case 'locker_bank': {
      const lockers = box(w * 0.95, 1.55, d * 0.82, '#1E3A8A', 0.45, 0.35);
      lockers.castShadow = true;
      const trim = box(w * 0.9, 0.08, d * 0.86, '#F59E0B', 0.35, 0.4);
      trim.position.y = 1.55;
      group.add(lockers, trim);
      break;
    }
    case 'lounge_sofa': {
      const seat = box(w * 0.94, 0.44, d * 0.84, '#6D28D9', 0.82, 0.02);
      seat.castShadow = true;
      const back = box(w * 0.94, 0.45, 0.24, '#5B21B6', 0.82, 0.02);
      back.position.set(0, 0.44, -d * 0.3);
      group.add(seat, back);
      break;
    }
    case 'medical_bed': {
      const frame = box(w * 0.92, 0.42, d * 0.94, '#E2E8F0', 0.45, 0.3);
      frame.castShadow = true;
      const blanket = box(w * 0.86, 0.14, d * 0.68, '#14B8A6', 0.82, 0.02);
      blanket.position.set(0, 0.42, d * 0.1);
      const pillow = box(w * 0.65, 0.14, 0.38, '#FFFFFF', 0.85, 0.02);
      pillow.position.set(0, 0.44, -d * 0.28);
      group.add(frame, blanket, pillow);
      break;
    }
    case 'pillar': {
      const col = box(w * 0.86, 2.2, d * 0.86, '#64748B', 0.65, 0.15);
      col.castShadow = true;
      col.receiveShadow = true;
      group.add(col);
      break;
    }
    case 'indoor_plant':
    default: {
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.18, 0.38, 12),
        assets.stdMaterial('#C26D4A', 0.75, 0.05),
      );
      pot.position.y = 0.19;
      pot.castShadow = true;
      const leafMat = assets.stdMaterial('#22C55E', 0.72, 0.04);
      const crown = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), leafMat);
      crown.position.y = 0.62;
      crown.castShadow = true;
      const topLeaf = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), assets.stdMaterial('#16A34A', 0.72, 0.04));
      topLeaf.position.set(0.08, 0.82, -0.05);
      group.add(pot, crown, topLeaf);
      break;
    }
  }

  group.position.set(cx, 0, cz);
  if (prop.rotation) {
    group.rotation.y = (-prop.rotation * Math.PI) / 180;
  }
  return group;
}

export function buildStylizedTree3D(
  assets: StudioAssetCache,
  x: number,
  z: number,
  kind: 'oak' | 'pine',
  snowy = false,
): THREE.Group {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.2, 0.9, 8),
    assets.stdMaterial('#78350F', 0.85, 0.02),
  );
  trunk.position.y = 0.45;
  trunk.castShadow = true;
  g.add(trunk);

  if (kind === 'pine') {
    const col = snowy ? '#BAE6FD' : '#15803D';
    [
      [0.85, 0.85, 0.95],
      [0.65, 0.75, 1.4],
      [0.45, 0.65, 1.8],
    ].forEach(([r, h, y]) => {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), assets.stdMaterial(col, 0.78, 0.02));
      cone.position.y = y;
      cone.castShadow = true;
      g.add(cone);
    });
  } else {
    const leafCol = snowy ? '#E0F2FE' : '#16A34A';
    const main = new THREE.Mesh(new THREE.SphereGeometry(0.72, 12, 10), assets.stdMaterial(leafCol, 0.75, 0.02));
    main.position.y = 1.25;
    main.castShadow = true;
    const sub = new THREE.Mesh(new THREE.SphereGeometry(0.48, 10, 8), assets.stdMaterial(snowy ? '#F0F9FF' : '#22C55E', 0.75, 0.02));
    sub.position.set(0.32, 1.48, 0.15);
    g.add(main, sub);
  }
  g.position.set(x, 0, z);
  return g;
}

export function buildStreetLamp3D(assets: StudioAssetCache, x: number, z: number, lit: boolean): THREE.Group {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.09, 1.85, 8),
    assets.stdMaterial('#1E293B', 0.4, 0.65),
  );
  pole.position.y = 0.92;
  pole.castShadow = true;
  const lantern = new THREE.Mesh(
    createBeveledBoxGeometry(0.32, 0.34, 0.32, 0.05, true),
    lit
      ? assets.getMaterial(
          'lamp_lit',
          () => new THREE.MeshStandardMaterial({ color: '#FEF08A', emissive: '#FBBF24', emissiveIntensity: 1.6 }),
        )
      : assets.stdMaterial('#E2E8F0', 0.3, 0.2),
  );
  lantern.position.y = 1.92;
  g.add(pole, lantern);
  g.position.set(x, 0, z);
  return g;
}

export function buildInteractiveProp3D(
  assets: StudioAssetCache,
  prop: InteractiveProp3DDesc,
): THREE.Group {
  const g = new THREE.Group();
  if (prop.kind === 'fountain') {
    const basin = new THREE.Mesh(
      new THREE.CylinderGeometry(1.35, 1.45, 0.34, 24),
      assets.stdMaterial('#94A3B8', 0.55, 0.1),
    );
    basin.position.y = 0.17;
    basin.castShadow = true;
    basin.receiveShadow = true;
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(1.18, 1.18, 0.22, 24),
      assets.getMaterial(
        'fountain_water',
        () => new THREE.MeshPhysicalMaterial({ color: '#38BDF8', roughness: 0.1, transmission: 0.35, transparent: true, opacity: 0.85 }),
      ),
    );
    water.position.y = 0.22;
    const spire = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.28, 0.95, 12),
      assets.stdMaterial('#E2E8F0', 0.45, 0.15),
    );
    spire.position.y = 0.58;
    g.add(basin, water, spire);
  } else if (prop.kind === 'sit') {
    const seat = new THREE.Mesh(
      createBeveledBoxGeometry(1.15, 0.14, 0.48, 0.03),
      assets.stdMaterial('#D97706', 0.62, 0.05),
    );
    seat.position.y = 0.34;
    seat.castShadow = true;
    const back = new THREE.Mesh(
      createBeveledBoxGeometry(1.15, 0.38, 0.12, 0.02),
      assets.stdMaterial('#92400E', 0.65, 0.05),
    );
    back.position.set(0, 0.42, -0.18);
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.34, 0.4), assets.stdMaterial('#1E293B', 0.5, 0.5));
    legL.position.set(-0.45, 0.17, 0);
    const legR = legL.clone();
    legR.position.set(0.45, 0.17, 0);
    g.add(seat, back, legL, legR);
  } else if (prop.kind === 'board') {
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.65, 0.14), assets.stdMaterial('#78350F', 0.7, 0.05));
    stand.position.y = 0.32;
    const frame = new THREE.Mesh(
      createBeveledBoxGeometry(1.25, 0.85, 0.14, 0.03),
      assets.stdMaterial('#78350F', 0.68, 0.05),
    );
    frame.position.y = 0.65;
    frame.castShadow = true;
    const cork = new THREE.Mesh(
      new THREE.PlaneGeometry(1.08, 0.68),
      assets.stdMaterial('#FEF3C7', 0.85, 0.02),
    );
    cork.position.set(0, 1.07, 0.075);
    g.add(stand, frame, cork);
  } else if (prop.kind === 'locker') {
    const body = new THREE.Mesh(
      createBeveledBoxGeometry(1.0, 1.45, 0.55, 0.04),
      assets.stdMaterial('#1E3A8A', 0.45, 0.35),
    );
    body.castShadow = true;
    g.add(body);
  } else if (prop.kind === 'hoop') {
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.1, 2.2, 10),
      assets.stdMaterial('#334155', 0.4, 0.7),
    );
    pole.position.y = 1.1;
    pole.castShadow = true;
    const board = new THREE.Mesh(
      createBeveledBoxGeometry(1.1, 0.72, 0.08, 0.02),
      assets.stdMaterial('#FFFFFF', 0.35, 0.1),
    );
    board.position.set(0, 1.78, 0.1);
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.24, 0.035, 8, 16),
      assets.stdMaterial('#EA580C', 0.35, 0.6),
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.set(0, 1.9, 0.38);
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 12, 10),
      assets.stdMaterial('#EA580C', 0.65, 0.05),
    );
    ball.position.set(0, 0.18, 0.45);
    ball.castShadow = true;
    g.add(pole, board, rim, ball);
  } else if (prop.kind === 'piano') {
    const body = new THREE.Mesh(
      createBeveledBoxGeometry(1.4, 0.85, 0.68, 0.05),
      assets.stdMaterial('#0F172A', 0.25, 0.2),
    );
    body.castShadow = true;
    const keys = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.08, 0.24),
      assets.stdMaterial('#FFFFFF', 0.3, 0.05),
    );
    keys.position.set(0, 0.66, 0.28);
    g.add(body, keys);
  } else if (prop.kind === 'canteen') {
    const counter = new THREE.Mesh(
      createBeveledBoxGeometry(1.4, 0.75, 0.65, 0.04),
      assets.stdMaterial('#F59E0B', 0.5, 0.1),
    );
    counter.castShadow = true;
    g.add(counter);
  }

  g.position.set(prop.x, 0, prop.z);
  return g;
}
