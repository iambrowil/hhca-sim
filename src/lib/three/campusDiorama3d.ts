import * as THREE from 'three';
import {
  getBuildingFloors,
  type BuildingConfig,
  type CampusProp,
  type CampusRoom,
  type CampusWall,
  type DayPhase,
  type FloorId,
  type WeatherType,
} from '../../types/campus';
import {
  buildCampusFixture3D,
  buildCustomWall3D,
  buildInteractiveProp3D,
  buildStreetLamp3D,
  buildStylizedTree3D,
  type InteractiveProp3DDesc,
} from './fixtures3d';
import { createBeveledBoxGeometry, type StudioAssetCache } from './studioAssets';

export interface DoorBadge3D {
  room: CampusRoom;
  anchor: THREE.Object3D;
}

export interface DioramaBuildResult {
  root: THREE.Group;
  floorPlaneMesh: THREE.Mesh;
  doorBadges: DoorBadge3D[];
}

export function buildOverworldDiorama3D(
  assets: StudioAssetCache,
  building: BuildingConfig,
  floor: FloorId,
  phase: DayPhase,
  weather: WeatherType,
  overworldWalls: CampusWall[],
  overworldProps: CampusProp[],
  interactiveProps: InteractiveProp3DDesc[],
): DioramaBuildResult {
  const root = new THREE.Group();
  const W = building.gridWidth;
  const H = building.gridHeight;
  const floorCfg = getBuildingFloors(building).find((f) => f.id === floor);
  const snowy = weather === 'rainy' || weather === 'stormy';
  const lit = phase === 'evening' || phase === 'night';

  // Thick Architectural Diorama Plinth Base (like Image 1 floating slab)
  const plinth = new THREE.Mesh(
    createBeveledBoxGeometry(W + 0.9, 1.25, H + 0.9, 0.14),
    assets.stdMaterial('#1E293B', 0.8, 0.08),
  );
  plinth.position.set(W / 2, -1.25, H / 2);
  plinth.receiveShadow = true;
  root.add(plinth);

  const plinthTrim = new THREE.Mesh(
    createBeveledBoxGeometry(W + 0.45, 0.16, H + 0.45, 0.08),
    assets.stdMaterial('#334155', 0.65, 0.12),
  );
  plinthTrim.position.set(W / 2, -0.14, H / 2);
  root.add(plinthTrim);

  // Main Floor Slab Surface
  let floorTex: THREE.Texture;
  if (floorCfg?.outdoor || floor === 'RD') {
    floorTex = assets.getTileFloorTexture(floorCfg?.floorColor || '#CBD5E1', '#E2E8F0', 10, 6);
  } else if (floor === 'G') {
    floorTex = assets.getGrassPlankTexture(snowy);
  } else {
    floorTex = assets.getWoodFloorTexture(floorCfg?.floorColor || '#DFC7A7', 8, 5);
  }

  const floorPlaneGeo = new THREE.BoxGeometry(W, 0.12, H);
  const floorPlaneMat = assets.stdMaterial('#FFFFFF', 0.78, 0.04, floorTex);
  const floorPlaneMesh = new THREE.Mesh(floorPlaneGeo, floorPlaneMat);
  floorPlaneMesh.position.set(W / 2, -0.06, H / 2);
  floorPlaneMesh.receiveShadow = true;
  root.add(floorPlaneMesh);

  // Ground Floor stone walkways, courtyard trees & lamps
  if (floor === 'G') {
    const stoneMat = assets.stdMaterial('#E9D8B4', 0.85, 0.02);
    const walkwayH = new THREE.Mesh(new THREE.BoxGeometry(W - 1.4, 0.03, 4.5), stoneMat);
    walkwayH.position.set(W / 2, 0.015, 10.5);
    walkwayH.receiveShadow = true;
    const walkwayV = new THREE.Mesh(new THREE.BoxGeometry(12.6, 0.03, H - 1.4), stoneMat);
    walkwayV.position.set(17, 0.016, H / 2);
    walkwayV.receiveShadow = true;
    root.add(walkwayH, walkwayV);

    root.add(buildStylizedTree3D(assets, W - 0.8, 1.5, 'pine', snowy));
    root.add(buildStylizedTree3D(assets, W - 0.8, 7.0, 'oak', snowy));
    root.add(buildStylizedTree3D(assets, 0.8, 6.0, 'pine', snowy));
    root.add(buildStreetLamp3D(assets, 9.6, 9.5, lit));
    root.add(buildStreetLamp3D(assets, 23, 11.4, lit));
  }

  // Two Back Cutaway Perimeter Walls (North z=0 & East x=W) so South/West stay open cutaway for Right-Up view!
  const backWallMat = assets.stdMaterial('#F1ECE4', 0.78, 0.04);
  const backWallCapMat = assets.stdMaterial('#475569', 0.6, 0.15);
  const northWall = new THREE.Mesh(new THREE.BoxGeometry(W + 0.36, 2.35, 0.28), backWallMat);
  northWall.position.set(W / 2, 1.175, -0.14);
  northWall.receiveShadow = true;
  northWall.castShadow = true;
  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.28, 2.35, H + 0.28), backWallMat);
  eastWall.position.set(W + 0.14, 1.175, H / 2);
  eastWall.receiveShadow = true;
  eastWall.castShadow = true;
  const northCap = new THREE.Mesh(new THREE.BoxGeometry(W + 0.42, 0.08, 0.34), backWallCapMat);
  northCap.position.set(W / 2, 2.38, -0.14);
  const eastCap = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.08, H + 0.34), backWallCapMat);
  eastCap.position.set(W + 0.14, 2.38, H / 2);
  root.add(northWall, eastWall, northCap, eastCap);

  // Skyline windows along North cutaway wall
  const skyTex = assets.getWindowSkylineTexture(phase);
  const winMat = new THREE.MeshStandardMaterial({
    map: skyTex,
    emissive: lit ? '#FDE047' : '#BAE6FD',
    emissiveMap: skyTex,
    emissiveIntensity: lit ? 0.55 : 0.35,
    roughness: 0.2,
  });
  for (let wx = 4; wx < W - 3; wx += 7) {
    const winFrame = new THREE.Mesh(
      createBeveledBoxGeometry(2.4, 1.25, 0.12, 0.03, true),
      assets.stdMaterial('#334155', 0.45, 0.3),
    );
    winFrame.position.set(wx, 1.38, 0.02);
    const winPane = new THREE.Mesh(new THREE.PlaneGeometry(2.15, 1.02), winMat);
    winPane.position.set(wx, 1.38, 0.09);
    root.add(winFrame, winPane);
  }

  // Cutaway 3D Rooms on This Floor (tall back walls, low cutaway front curbs, glowing doorway arch)
  const floorRooms = building.rooms.filter((r) => r.floor === floor);
  const doorBadges: DoorBadge3D[] = [];

  for (const rm of floorRooms) {
    const rg = new THREE.Group();
    const rcx = rm.x + rm.w / 2;
    const rcz = rm.y + rm.h / 2;

    if (rm.category === 'court') {
      const courtSlab = new THREE.Mesh(
        new THREE.BoxGeometry(rm.w, 0.08, rm.h),
        assets.stdMaterial('#FFFFFF', 0.65, 0.05, assets.getCourtFloorTexture()),
      );
      courtSlab.position.set(rcx, 0.04, rcz);
      courtSlab.receiveShadow = true;
      rg.add(courtSlab);
    } else if (rm.category === 'exit') {
      const grassPatch = new THREE.Mesh(
        createBeveledBoxGeometry(rm.w, 0.08, rm.h, 0.08),
        assets.stdMaterial('#BBF7D0', 0.8, 0.02),
      );
      grassPatch.position.set(rcx, 0.04, rcz);
      grassPatch.receiveShadow = true;
      rg.add(grassPatch);
      rg.add(buildStylizedTree3D(assets, rm.x + 1.2, rm.y + 1.2, 'pine', snowy));
      rg.add(buildStylizedTree3D(assets, rm.x + rm.w - 1.2, rm.y + 1.4, 'oak', snowy));
    } else {
      const roomFloorTex =
        rm.category === 'canteen'
          ? assets.getTileFloorTexture('#FEF3C7', '#FDE68A', Math.max(2, Math.round(rm.w / 2)), Math.max(2, Math.round(rm.h / 2)))
          : assets.getWoodFloorTexture('#E5C59A', Math.max(2, Math.round(rm.w / 2)), Math.max(2, Math.round(rm.h / 2)));
      const slab = new THREE.Mesh(
        createBeveledBoxGeometry(rm.w, 0.09, rm.h, 0.06),
        assets.stdMaterial('#FFFFFF', 0.72, 0.05, roomFloorTex),
      );
      slab.position.set(rcx, 0.045, rcz);
      slab.receiveShadow = true;
      rg.add(slab);

      // Cutaway Shell: tall back walls (North & East) + low cutaway curbs (South & West)
      const wallCol = rm.colorHex || '#E2E8F0';
      const backMat = assets.stdMaterial(wallCol, 0.72, 0.04);
      const trimMat = assets.stdMaterial('#1E293B', 0.5, 0.2);

      const nWall = new THREE.Mesh(new THREE.BoxGeometry(rm.w, 1.85, 0.18), backMat);
      nWall.position.set(rcx, 0.925, rm.y + 0.09);
      nWall.castShadow = true;
      nWall.receiveShadow = true;
      const nTrim = new THREE.Mesh(new THREE.BoxGeometry(rm.w + 0.04, 0.08, 0.22), trimMat);
      nTrim.position.set(rcx, 1.88, rm.y + 0.09);

      const eWall = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.85, rm.h), backMat);
      eWall.position.set(rm.x + rm.w - 0.09, 0.925, rcz);
      eWall.castShadow = true;
      eWall.receiveShadow = true;
      const eTrim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, rm.h + 0.04), trimMat);
      eTrim.position.set(rm.x + rm.w - 0.09, 1.88, rcz);

      const sCurb = new THREE.Mesh(new THREE.BoxGeometry(rm.w, 0.36, 0.14), backMat);
      sCurb.position.set(rcx, 0.18, rm.y + rm.h - 0.07);
      sCurb.castShadow = true;
      const wCurb = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, rm.h), backMat);
      wCurb.position.set(rm.x + 0.07, 0.18, rcz);
      wCurb.castShadow = true;

      rg.add(nWall, nTrim, eWall, eTrim, sCurb, wCurb);

      // Cozy Miniature Hint Furniture inside Room Shell so cutaway looks alive
      if (rm.category === 'classroom' || rm.category === 'lab') {
        const wb = new THREE.Mesh(
          new THREE.BoxGeometry(Math.min(2.6, rm.w * 0.45), 0.72, 0.08),
          assets.stdMaterial('#FFFFFF', 0.4, 0.05),
        );
        wb.position.set(rcx, 1.15, rm.y + 0.22);
        rg.add(wb);
        for (let dx = rm.x + 1.6; dx < rm.x + rm.w - 1.2; dx += 2.3) {
          for (let dz = rm.y + 1.8; dz < rm.y + rm.h - 1.2; dz += 2.1) {
            const dsk = new THREE.Mesh(
              createBeveledBoxGeometry(1.1, 0.48, 0.65, 0.03),
              assets.stdMaterial('#D9A773', 0.65, 0.05),
            );
            dsk.position.set(dx, 0.08, dz);
            dsk.castShadow = true;
            rg.add(dsk);
          }
        }
      } else if (rm.category === 'library') {
        for (let bx = rm.x + 1.8; bx < rm.x + rm.w - 1.5; bx += 2.6) {
          const sh = new THREE.Mesh(
            createBeveledBoxGeometry(1.6, 1.15, 0.5, 0.03),
            assets.stdMaterial('#78350F', 0.7, 0.04),
          );
          sh.position.set(bx, 0.08, rm.y + 0.7);
          sh.castShadow = true;
          rg.add(sh);
        }
      } else if (rm.category === 'canteen') {
        const counter = new THREE.Mesh(
          createBeveledBoxGeometry(rm.w * 0.65, 0.65, 0.85, 0.05),
          assets.stdMaterial('#9A3412', 0.6, 0.1),
        );
        counter.position.set(rcx, 0.08, rm.y + 1.4);
        counter.castShadow = true;
        rg.add(counter);
      }
    }

    // Glowing Warm Doorway Mat & Frame
    const doorMat = new THREE.Mesh(
      createBeveledBoxGeometry(1.15, 0.08, 0.65, 0.04),
      assets.getMaterial(
        'door_mat_glow',
        () => new THREE.MeshStandardMaterial({ color: '#FBBF24', emissive: '#D97706', emissiveIntensity: 0.45, roughness: 0.4 }),
      ),
    );
    doorMat.position.set(rm.doorX, 0.05, rm.doorY);
    rg.add(doorMat);

    const doorPostL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.25, 0.14), assets.stdMaterial('#78350F', 0.6, 0.1));
    doorPostL.position.set(rm.doorX - 0.52, 0.625, rm.doorY);
    const doorPostR = doorPostL.clone();
    doorPostR.position.set(rm.doorX + 0.52, 0.625, rm.doorY);
    const doorLintel = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 0.18), assets.stdMaterial('#B45309', 0.5, 0.15));
    doorLintel.position.set(rm.doorX, 1.25, rm.doorY);
    rg.add(doorPostL, doorPostR, doorLintel);

    const badgeAnchor = new THREE.Object3D();
    badgeAnchor.position.set(rcx, 2.25, rcz);
    rg.add(badgeAnchor);
    doorBadges.push({ room: rm, anchor: badgeAnchor });

    root.add(rg);
  }

  // Custom Overworld Walls & Fixtures
  for (const w of overworldWalls) {
    root.add(buildCustomWall3D(assets, w));
  }
  for (const prop of overworldProps) {
    root.add(buildCampusFixture3D(assets, prop));
  }
  for (const ip of interactiveProps) {
    root.add(buildInteractiveProp3D(assets, ip));
  }

  return { root, floorPlaneMesh, doorBadges };
}

export function buildRoomDiorama3D(
  assets: StudioAssetCache,
  building: BuildingConfig,
  room: CampusRoom,
  phase: DayPhase,
  roomWalls: CampusWall[],
  roomProps: CampusProp[],
  interactiveProps: InteractiveProp3DDesc[],
): DioramaBuildResult {
  const root = new THREE.Group();
  const minX = 1.6;
  const maxX = building.gridWidth - 1.6;
  const minZ = 2.8;
  const maxZ = 18.6;
  const rw = maxX - minX;
  const rh = maxZ - minZ;
  const rcx = (minX + maxX) / 2;
  const rcz = (minZ + maxZ) / 2;
  const lit = phase === 'evening' || phase === 'night';

  // Floating Architectural Plinth Slab (Image 1 cutaway diorama look!)
  const plinth = new THREE.Mesh(
    createBeveledBoxGeometry(rw + 1.0, 1.35, rh + 1.0, 0.18),
    assets.stdMaterial('#1E293B', 0.82, 0.08),
  );
  plinth.position.set(rcx, -1.35, rcz);
  plinth.receiveShadow = true;
  root.add(plinth);

  const subTrim = new THREE.Mesh(
    createBeveledBoxGeometry(rw + 0.55, 0.16, rh + 0.55, 0.1),
    assets.stdMaterial('#334155', 0.65, 0.12),
  );
  subTrim.position.set(rcx, -0.14, rcz);
  root.add(subTrim);

  // Room Floor Surface (Hardwood Oak / Checkered Canteen / Basketball Court)
  let floorTex: THREE.Texture;
  if (room.category === 'court') {
    floorTex = assets.getCourtFloorTexture();
  } else if (room.category === 'canteen') {
    floorTex = assets.getTileFloorTexture('#FEF3C7', '#FDE68A', 8, 5);
  } else {
    floorTex = assets.getWoodFloorTexture('#D9B182', 6, 4);
  }
  const floorPlaneMesh = new THREE.Mesh(
    new THREE.BoxGeometry(rw, 0.14, rh),
    assets.stdMaterial('#FFFFFF', 0.68, 0.04, floorTex),
  );
  floorPlaneMesh.position.set(rcx, -0.07, rcz);
  floorPlaneMesh.receiveShadow = true;
  root.add(floorPlaneMesh);

  // Two Cutaway Back Walls (North at minZ, East at maxX) — South & West remain open cutaway!
  const wallColor = room.colorHex || '#ECE5DC';
  const wallMat = assets.stdMaterial(wallColor, 0.76, 0.03);
  const baseboardMat = assets.stdMaterial('#475569', 0.62, 0.1);
  const wallH = 4.2;

  const northWall = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.45, wallH, 0.36), wallMat);
  northWall.position.set(rcx, wallH / 2, minZ - 0.18);
  northWall.castShadow = true;
  northWall.receiveShadow = true;

  const eastWall = new THREE.Mesh(new THREE.BoxGeometry(0.36, wallH, rh + 0.36), wallMat);
  eastWall.position.set(maxX + 0.18, wallH / 2, rcz);
  eastWall.castShadow = true;
  eastWall.receiveShadow = true;

  const northBase = new THREE.Mesh(new THREE.BoxGeometry(rw + 0.5, 0.18, 0.42), baseboardMat);
  northBase.position.set(rcx, 0.09, minZ - 0.18);
  const eastBase = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.18, rh + 0.4), baseboardMat);
  eastBase.position.set(maxX + 0.18, 0.09, rcz);

  root.add(northWall, eastWall, northBase, eastBase);

  // Dual Glowing Skyline Windows on East Back Wall (Image 1 aesthetic facing into room!)
  const skyTex = assets.getWindowSkylineTexture(phase);
  const winPaneMat = new THREE.MeshStandardMaterial({
    map: skyTex,
    emissive: lit ? '#FDE047' : '#BAE6FD',
    emissiveMap: skyTex,
    emissiveIntensity: lit ? 0.65 : 0.45,
    roughness: 0.15,
  });
  [minZ + rh * 0.28, minZ + rh * 0.72].forEach((wz) => {
    const wFrame = new THREE.Mesh(
      createBeveledBoxGeometry(0.14, 2.0, 3.2, 0.04, true),
      assets.stdMaterial('#FFFFFF', 0.4, 0.1),
    );
    wFrame.position.set(maxX - 0.04, 2.35, wz);
    const wPane = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 1.65), winPaneMat);
    wPane.rotation.y = -Math.PI / 2;
    wPane.position.set(maxX - 0.12, 2.35, wz);
    root.add(wFrame, wPane);
  });

  // Glowing Amber Hex Accent Lights on North Wall (homage to Image 1!)
  const hexMat = assets.getMaterial(
    'wall_hex_glow',
    () => new THREE.MeshStandardMaterial({ color: '#FDE047', emissive: '#F59E0B', emissiveIntensity: 1.5 }),
  );
  const hexGeo = assets.getGeometry('wall_hex_geo', () => new THREE.CylinderGeometry(0.24, 0.24, 0.08, 6));
  [
    [minX + rw * 0.24, 2.75],
    [minX + rw * 0.24 + 0.45, 2.48],
    [minX + rw * 0.24 + 0.45, 3.02],
  ].forEach(([hxPos, hy]) => {
    const hx = new THREE.Mesh(hexGeo, hexMat);
    hx.rotation.x = Math.PI / 2;
    hx.position.set(hxPos, hy, minZ + 0.04);
    root.add(hx);
  });

  // Smart Whiteboard or Banner on North Center Wall
  if (room.category === 'classroom' || room.category === 'lab' || room.category === 'library') {
    const wbFrame = new THREE.Mesh(
      createBeveledBoxGeometry(5.6, 2.15, 0.14, 0.04, true),
      assets.stdMaterial('#1E293B', 0.4, 0.3),
    );
    wbFrame.position.set(rcx, 2.3, minZ + 0.06);
    const wbFace = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 1.85),
      assets.stdMaterial('#FFFFFF', 0.35, 0.02, assets.getWhiteboardTexture(room.name)),
    );
    wbFace.position.set(rcx, 2.3, minZ + 0.14);
    root.add(wbFrame, wbFace);
  }

  // Default furniture ONLY when no custom non-fire-safety layout furniture was placed
  const hasCustomFurniture = roomProps.some((p) => p.category !== 'fire_safety');
  if (!hasCustomFurniture) {
    if (room.category === 'classroom' || room.category === 'lab') {
      const xs = [7.75, 16.0, 24.25];
      const zs = [6.0, 11.0];
      for (const gx of xs) {
        for (const gz of zs) {
          root.add(
            buildCampusFixture3D(assets, {
              id: `def_${gx}_${gz}`,
              floor: room.floor,
              category: room.category === 'lab' ? 'laboratory' : 'classroom',
              type: room.category === 'lab' ? 'lab_bench' : 'student_desk',
              label: 'Desk',
              x: gx - 2.1,
              y: gz - 0.8,
              w: 4.2,
              h: 1.5,
              rotation: 0,
              solid: true,
            }),
          );
        }
      }
    } else if (room.category === 'library') {
      root.add(
        buildCampusFixture3D(assets, {
          id: 'def_lib_l',
          floor: room.floor,
          category: 'classroom',
          type: 'bookshelf',
          label: 'Bookshelf',
          x: 4,
          y: 3.5,
          w: 5.5,
          h: 1.4,
          rotation: 0,
          solid: true,
        }),
        buildCampusFixture3D(assets, {
          id: 'def_lib_r',
          floor: room.floor,
          category: 'classroom',
          type: 'bookshelf',
          label: 'Bookshelf',
          x: 22.5,
          y: 3.5,
          w: 5.5,
          h: 1.4,
          rotation: 0,
          solid: true,
        }),
        buildCampusFixture3D(assets, {
          id: 'def_tbl_l',
          floor: room.floor,
          category: 'classroom',
          type: 'reading_table',
          label: 'Study Table',
          x: 7,
          y: 9.2,
          w: 3.5,
          h: 2.2,
          rotation: 0,
          solid: true,
        }),
        buildCampusFixture3D(assets, {
          id: 'def_tbl_r',
          floor: room.floor,
          category: 'classroom',
          type: 'reading_table',
          label: 'Study Table',
          x: 21.5,
          y: 9.2,
          w: 3.5,
          h: 2.2,
          rotation: 0,
          solid: true,
        }),
      );
    } else if (room.category === 'canteen') {
      const counter = new THREE.Mesh(
        createBeveledBoxGeometry(22, 1.05, 1.6, 0.08),
        assets.stdMaterial('#9A3412', 0.55, 0.1),
      );
      counter.position.set(16, 0, 4.9);
      counter.castShadow = true;
      root.add(counter);
      [6, 21.8].forEach((tx, idx) => {
        root.add(
          buildCampusFixture3D(assets, {
            id: `def_cant_${idx}`,
            floor: room.floor,
            category: 'classroom',
            type: 'reading_table',
            label: 'Dining Table',
            x: tx,
            y: 9.8,
            w: 4.2,
            h: 2.0,
            rotation: 0,
            solid: true,
          }),
        );
      });
    } else if (room.category === 'stairs' || room.category === 'elevator') {
      const upPad = new THREE.Mesh(
        createBeveledBoxGeometry(3.8, 0.16, 2.8, 0.08),
        assets.getMaterial(
          'stairs_up_pad',
          () => new THREE.MeshStandardMaterial({ color: '#2563EB', emissive: '#1D4ED8', emissiveIntensity: 0.45 }),
        ),
      );
      upPad.position.set(11, 0, 8.5);
      const downPad = new THREE.Mesh(
        createBeveledBoxGeometry(3.8, 0.16, 2.8, 0.08),
        assets.getMaterial(
          'stairs_down_pad',
          () => new THREE.MeshStandardMaterial({ color: '#D97706', emissive: '#B45309', emissiveIntensity: 0.45 }),
        ),
      );
      downPad.position.set(21, 0, 8.5);
      root.add(upPad, downPad);
    } else if (room.category !== 'court') {
      root.add(
        buildCampusFixture3D(assets, {
          id: 'def_off_shelf',
          floor: room.floor,
          category: 'classroom',
          type: 'bookshelf',
          label: 'Bookshelf',
          x: 3,
          y: 3.3,
          w: 4,
          h: 1.2,
          rotation: 0,
          solid: true,
        }),
        buildCampusFixture3D(assets, {
          id: 'def_off_desk',
          floor: room.floor,
          category: 'classroom',
          type: 'teacher_desk',
          label: 'Desk',
          x: 12.5,
          y: 5.5,
          w: 6.5,
          h: 1.7,
          rotation: 0,
          solid: true,
        }),
        buildCampusFixture3D(assets, {
          id: 'def_off_plant',
          floor: room.floor,
          category: 'furniture',
          type: 'indoor_plant',
          label: 'Plant',
          x: 27,
          y: 3.6,
          w: 1.1,
          h: 1.1,
          rotation: 0,
          solid: true,
        }),
      );
      if (room.category === 'clinic') {
        root.add(
          buildCampusFixture3D(assets, {
            id: 'def_clinic_bed',
            floor: room.floor,
            category: 'furniture',
            type: 'medical_bed',
            label: 'Clinic Bed',
            x: 24,
            y: 6.5,
            w: 3.2,
            h: 4.2,
            rotation: 0,
            solid: true,
          }),
        );
      }
    }
  }

  // Admin / Co-Editor Custom Room Walls & Fire-Safety / Lab Fixtures
  for (const w of roomWalls) {
    root.add(buildCustomWall3D(assets, w));
  }
  for (const prop of roomProps) {
    root.add(buildCampusFixture3D(assets, prop));
  }
  for (const ip of interactiveProps) {
    root.add(buildInteractiveProp3D(assets, ip));
  }

  // Illuminated Green Exit Threshold Pad (South Cutaway Edge)
  const exitPad = new THREE.Mesh(
    createBeveledBoxGeometry(3.4, 0.1, 1.1, 0.06),
    assets.getMaterial(
      'exit_pad_glow',
      () => new THREE.MeshStandardMaterial({ color: '#10B981', emissive: '#059669', emissiveIntensity: 0.55 }),
    ),
  );
  exitPad.position.set(16, 0.02, 18.0);
  root.add(exitPad);

  return { root, floorPlaneMesh, doorBadges: [] };
}
