'use client'

import { Crosshair, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { useApp } from '@/lib/store'
import { BODY_REGIONS, getRegionLabel, type BodyRegionId } from '@/lib/symptoms-data'
import { cn } from '@/lib/utils'

export type SelectedBodyPoint = {
  pointId: string
  label: string
  region: BodyRegionId
  suggestedSymptom?: string
}

interface Body3DProps {
  view: 'front' | 'back'
  selected: BodyRegionId[]
  onToggle: (id: BodyRegionId) => void
  selectedPoints?: string[]
  onTogglePoint?: (point: SelectedBodyPoint) => void
  trackedRegions?: BodyRegionId[]
}

export const BODY_POINTS: Array<
  SelectedBodyPoint & {
    markerPos: [number, number, number]
    group: 'head' | 'torso' | 'left_arm' | 'right_arm' | 'left_leg' | 'right_leg'
  }
> = [
  { pointId: 'scalp', label: 'Scalp & Crown', region: 'hair_scalp', suggestedSymptom: 'Scalp tenderness', markerPos: [0, 1.77, 0], group: 'head' },
  { pointId: 'head_eyes', label: 'Head, Forehead & Eyes', region: 'head', suggestedSymptom: 'Headache', markerPos: [0, 1.67, 0.095], group: 'head' },
  { pointId: 'neck', label: 'Neck & Throat', region: 'neck_throat', suggestedSymptom: 'Neck stiffness', markerPos: [0, 1.50, 0.055], group: 'head' },
  { pointId: 'chest', label: 'Chest', region: 'chest', suggestedSymptom: 'Chest tightness or pain', markerPos: [0, 1.32, 0.115], group: 'torso' },
  { pointId: 'abdomen', label: 'Abdomen / Stomach', region: 'abdomen', suggestedSymptom: 'Stomach cramping', markerPos: [0, 1.09, 0.105], group: 'torso' },
  { pointId: 'pelvis', label: 'Pelvis & Hip', region: 'pelvis', suggestedSymptom: 'Lower pelvic cramping', markerPos: [0, 0.90, 0.105], group: 'torso' },
  { pointId: 'upper_back', label: 'Upper Back & Shoulder Blades', region: 'upper_back', suggestedSymptom: 'Upper back tightness', markerPos: [0, 1.31, -0.105], group: 'torso' },
  { pointId: 'lower_back', label: 'Lower Back & Spine', region: 'lower_back', suggestedSymptom: 'Lower back ache', markerPos: [0, 1.07, -0.095], group: 'torso' },

  // Left arm (viewer's right, +x)
  { pointId: 'left_shoulder', label: 'Left Shoulder', region: 'left_arm', suggestedSymptom: 'Shoulder stiffness', markerPos: [0.225, 1.40, 0], group: 'left_arm' },
  { pointId: 'left_upper_arm', label: 'Left Upper Arm', region: 'left_arm', suggestedSymptom: 'Muscle soreness', markerPos: [0.256, 1.24, 0.005], group: 'left_arm' },
  { pointId: 'left_elbow', label: 'Left Elbow', region: 'left_arm', suggestedSymptom: 'Joint or elbow ache', markerPos: [0.282, 1.10, -0.005], group: 'left_arm' },
  { pointId: 'left_forearm', label: 'Left Forearm', region: 'left_arm', suggestedSymptom: 'Muscle soreness', markerPos: [0.298, 0.97, 0.018], group: 'left_arm' },
  { pointId: 'left_wrist', label: 'Left Wrist', region: 'left_arm', suggestedSymptom: 'Wrist pain', markerPos: [0.308, 0.855, 0.036], group: 'left_arm' },
  { pointId: 'left_hand', label: 'Left Hand & Fingers', region: 'left_arm', suggestedSymptom: 'Tingling or numbness', markerPos: [0.312, 0.77, 0.045], group: 'left_arm' },

  // Right arm (viewer's left, -x)
  { pointId: 'right_shoulder', label: 'Right Shoulder', region: 'right_arm', suggestedSymptom: 'Shoulder stiffness', markerPos: [-0.225, 1.40, 0], group: 'right_arm' },
  { pointId: 'right_upper_arm', label: 'Right Upper Arm', region: 'right_arm', suggestedSymptom: 'Muscle soreness', markerPos: [-0.256, 1.24, 0.005], group: 'right_arm' },
  { pointId: 'right_elbow', label: 'Right Elbow', region: 'right_arm', suggestedSymptom: 'Joint or elbow ache', markerPos: [-0.282, 1.10, -0.005], group: 'right_arm' },
  { pointId: 'right_forearm', label: 'Right Forearm', region: 'right_arm', suggestedSymptom: 'Muscle soreness', markerPos: [-0.298, 0.97, 0.018], group: 'right_arm' },
  { pointId: 'right_wrist', label: 'Right Wrist', region: 'right_arm', suggestedSymptom: 'Wrist pain', markerPos: [-0.308, 0.855, 0.036], group: 'right_arm' },
  { pointId: 'right_hand', label: 'Right Hand & Fingers', region: 'right_arm', suggestedSymptom: 'Tingling or numbness', markerPos: [-0.312, 0.77, 0.045], group: 'right_arm' },

  // Left leg (+x)
  { pointId: 'left_thigh', label: 'Left Thigh', region: 'left_leg', suggestedSymptom: 'Muscle fatigue', markerPos: [0.098, 0.67, 0.015], group: 'left_leg' },
  { pointId: 'left_knee', label: 'Left Knee', region: 'left_leg', suggestedSymptom: 'Knee pain', markerPos: [0.094, 0.47, 0.045], group: 'left_leg' },
  { pointId: 'left_calf', label: 'Left Shin & Calf', region: 'left_leg', suggestedSymptom: 'Calf cramp', markerPos: [0.094, 0.28, 0.01], group: 'left_leg' },
  { pointId: 'left_ankle', label: 'Left Ankle', region: 'feet_toes', suggestedSymptom: 'Ankle swelling', markerPos: [0.094, 0.09, 0.018], group: 'left_leg' },
  { pointId: 'left_foot', label: 'Left Foot & Toes', region: 'feet_toes', suggestedSymptom: 'Toe stiffness or pain', markerPos: [0.094, 0.035, 0.08], group: 'left_leg' },

  // Right leg (-x)
  { pointId: 'right_thigh', label: 'Right Thigh', region: 'right_leg', suggestedSymptom: 'Muscle fatigue', markerPos: [-0.098, 0.67, 0.015], group: 'right_leg' },
  { pointId: 'right_knee', label: 'Right Knee', region: 'right_leg', suggestedSymptom: 'Knee pain', markerPos: [-0.094, 0.47, 0.045], group: 'right_leg' },
  { pointId: 'right_calf', label: 'Right Shin & Calf', region: 'right_leg', suggestedSymptom: 'Calf cramp', markerPos: [-0.094, 0.28, 0.01], group: 'right_leg' },
  { pointId: 'right_ankle', label: 'Right Ankle', region: 'feet_toes', suggestedSymptom: 'Ankle swelling', markerPos: [-0.094, 0.09, 0.018], group: 'right_leg' },
  { pointId: 'right_foot', label: 'Right Foot & Toes', region: 'feet_toes', suggestedSymptom: 'Toe stiffness or pain', markerPos: [-0.094, 0.035, 0.08], group: 'right_leg' },
]

const POINT_MAP = new Map(BODY_POINTS.map((p) => [p.pointId, p]))

const ZONE_CAMERA_TARGETS: Record<string, { label: string; targetY: number; targetX?: number; dist: number; zSign?: number }> = {
  full: { label: 'Full Body', targetY: 0.90, targetX: 0, dist: 3.12 },
  head: { label: 'Head & Neck', targetY: 1.62, targetX: 0, dist: 1.15 },
  torso: { label: 'Chest & Back', targetY: 1.18, targetX: 0, dist: 1.52 },
  arms: { label: 'Arms & Wrists', targetY: 1.05, targetX: 0, dist: 1.88 },
  legs: { label: 'Knees, Ankles & Feet', targetY: 0.36, targetX: 0, dist: 1.75 },
}

function getZoneDistance(zoneKey: string, aspect: number): number {
  const base = ZONE_CAMERA_TARGETS[zoneKey]?.dist ?? 3.12
  const safeAspect = Math.max(0.58, Math.min(1.8, aspect || 0.85))
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(36 / 2))
  if (zoneKey === 'full') {
    // Frame entire human body + plinth (-0.04m..1.84m = 1.88m tall, ~0.78m arm span) with balanced margin
    const fitVert = 1.94 / (2 * tanHalfFov)
    const fitHoriz = 0.82 / (2 * tanHalfFov * safeAspect)
    return Math.max(3.08, fitVert, fitHoriz)
  }
  if (zoneKey === 'arms' && safeAspect < 0.95) {
    return Math.max(base, 0.78 / (2 * tanHalfFov * safeAspect))
  }
  if (zoneKey === 'torso' && safeAspect < 0.85) {
    return Math.max(base, 0.56 / (2 * tanHalfFov * safeAspect))
  }
  return base
}

type PointMatEntry = {
  pointId: string
  region: BodyRegionId
  material: THREE.MeshStandardMaterial
  baseColor: number
}

export function Body3D({
  view,
  selected,
  onToggle,
  selectedPoints = [],
  onTogglePoint,
  trackedRegions = [],
}: Body3DProps) {
  const { tr, t } = useApp()
  const mountRef = useRef<HTMLDivElement>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const targetCamPosRef = useRef<THREE.Vector3 | null>(null)
  const targetLookAtRef = useRef<THREE.Vector3 | null>(null)

  const selectedRef = useRef<BodyRegionId[]>(selected)
  const selectedPointsRef = useRef<string[]>(selectedPoints)
  const trackedRef = useRef<BodyRegionId[]>(trackedRegions)
  const hoveredPointRef = useRef<string | null>(null)
  const onToggleRef = useRef(onToggle)
  const onTogglePointRef = useRef(onTogglePoint)
  const matEntriesRef = useRef<PointMatEntry[]>([])
  const beaconsGroupRef = useRef<THREE.Group | null>(null)
  const jointHotspotsRef = useRef<Map<string, THREE.Mesh>>(new Map())

  const [hoveredPointId, setHoveredPointId] = useState<string | null>(null)
  const [localPoints, setLocalPoints] = useState<string[]>([])
  const [webglUnsupported, setWebglUnsupported] = useState(false)
  const [activeZone, setActiveZone] = useState<string>('full')

  const activePointIds = onTogglePoint ? selectedPoints : localPoints

  selectedRef.current = selected
  selectedPointsRef.current = activePointIds
  trackedRef.current = trackedRegions
  onToggleRef.current = onToggle
  onTogglePointRef.current = onTogglePoint

  const hoveredPoint = hoveredPointId ? POINT_MAP.get(hoveredPointId) || null : null

  // Determine which pinpoint group to show for quick sub-part picking
  const activeLimbGroup = useMemo(() => {
    if (hoveredPoint && ['left_arm', 'right_arm', 'left_leg', 'right_leg'].includes(hoveredPoint.group)) {
      return hoveredPoint.group
    }
    const lastPid = activePointIds[activePointIds.length - 1]
    const lastPt = lastPid ? POINT_MAP.get(lastPid) : null
    if (lastPt && ['left_arm', 'right_arm', 'left_leg', 'right_leg'].includes(lastPt.group)) {
      return lastPt.group
    }
    if (selected.includes('left_arm')) return 'left_arm'
    if (selected.includes('right_arm')) return 'right_arm'
    if (selected.includes('left_leg')) return 'left_leg'
    if (selected.includes('right_leg')) return 'right_leg'
    return null
  }, [hoveredPoint, activePointIds, selected])

  const quickPinpoints = useMemo(() => {
    if (activeLimbGroup) {
      return BODY_POINTS.filter((p) => p.group === activeLimbGroup)
    }
    if (activeZone === 'arms') {
      return BODY_POINTS.filter((p) => p.group === 'left_arm' || p.group === 'right_arm')
    }
    if (activeZone === 'legs') {
      return BODY_POINTS.filter((p) => p.group === 'left_leg' || p.group === 'right_leg')
    }
    if (activeZone === 'head') {
      return BODY_POINTS.filter((p) => p.group === 'head')
    }
    if (activeZone === 'torso') {
      return BODY_POINTS.filter((p) => p.group === 'torso')
    }
    // Default highlighted quick points
    return BODY_POINTS.filter((p) =>
      ['left_shoulder', 'left_elbow', 'left_wrist', 'right_shoulder', 'right_wrist', 'chest', 'abdomen', 'lower_back', 'left_knee', 'right_ankle'].includes(
        p.pointId,
      ),
    )
  }, [activeLimbGroup, activeZone])

  const handlePointActivation = (pt: (typeof BODY_POINTS)[number]) => {
    if (onTogglePointRef.current) {
      onTogglePointRef.current({
        pointId: pt.pointId,
        label: pt.label,
        region: pt.region,
        suggestedSymptom: pt.suggestedSymptom,
      })
    } else {
      setLocalPoints((prev) => (prev.includes(pt.pointId) ? prev.filter((x) => x !== pt.pointId) : [...prev, pt.pointId]))
      onToggleRef.current(pt.region)
    }
  }

  // Sync colors, pinpoint beacons, and joint hotspots when selection/hover changes
  useEffect(() => {
    const pointSet = new Set(activePointIds)
    const hasPointInRegion = new Set<BodyRegionId>()
    for (const pid of activePointIds) {
      const pt = POINT_MAP.get(pid)
      if (pt) hasPointInRegion.add(pt.region)
    }

    for (const entry of matEntriesRef.current) {
      const isPointSelected = pointSet.has(entry.pointId)
      const isRegionOnlySelected = !isPointSelected && selected.includes(entry.region) && !hasPointInRegion.has(entry.region)
      const isHovered = hoveredPointId === entry.pointId
      const isTracked = trackedRegions.includes(entry.region)

      if (isPointSelected) {
        entry.material.color.setHex(0xc9553d)
        entry.material.emissive.setHex(0x8f2d19)
        entry.material.emissiveIntensity = 0.42
      } else if (isHovered) {
        entry.material.color.setHex(0x6e9c85)
        entry.material.emissive.setHex(0x254c3b)
        entry.material.emissiveIntensity = 0.25
      } else if (isRegionOnlySelected) {
        entry.material.color.setHex(0x3a6f57)
        entry.material.emissive.setHex(0x1f4534)
        entry.material.emissiveIntensity = 0.22
      } else if (isTracked) {
        entry.material.color.setHex(0xd6c0b3)
        entry.material.emissive.setHex(0x8c4d3a)
        entry.material.emissiveIntensity = 0.14
      } else {
        entry.material.color.setHex(entry.baseColor)
        entry.material.emissive.setHex(0x000000)
        entry.material.emissiveIntensity = 0
      }
    }

    // Update subtle joint hotspot markers
    jointHotspotsRef.current.forEach((mesh, pid) => {
      const mat = mesh.material as THREE.MeshStandardMaterial
      const isSel = pointSet.has(pid)
      const isHov = hoveredPointId === pid
      if (isSel) {
        mat.color.setHex(0xc9553d)
        mat.emissive.setHex(0xc9553d)
        mat.emissiveIntensity = 0.85
        mat.opacity = 0.95
        mesh.scale.setScalar(1.45)
      } else if (isHov) {
        mat.color.setHex(0x254c3b)
        mat.emissive.setHex(0x254c3b)
        mat.emissiveIntensity = 0.65
        mat.opacity = 0.9
        mesh.scale.setScalar(1.3)
      } else {
        mat.color.setHex(0x527a66)
        mat.emissive.setHex(0x254c3b)
        mat.emissiveIntensity = 0.18
        mat.opacity = 0.36
        mesh.scale.setScalar(1)
      }
    })

    // Sync pulsing pain rings for actively selected points
    const beaconsGroup = beaconsGroupRef.current
    if (beaconsGroup) {
      while (beaconsGroup.children.length > 0) {
        const child = beaconsGroup.children.pop()
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose()
          ;(child.material as THREE.Material).dispose()
        }
      }
      for (const pid of activePointIds) {
        const pt = POINT_MAP.get(pid)
        if (!pt) continue
        const ring = new THREE.Mesh(
          new THREE.RingGeometry(0.022, 0.032, 28),
          new THREE.MeshBasicMaterial({ color: 0xd94b34, side: THREE.DoubleSide, transparent: true, opacity: 0.9, depthTest: false }),
        )
        ring.position.set(...pt.markerPos)
        ring.renderOrder = 10
        beaconsGroup.add(ring)
      }
    }
  }, [selected, activePointIds, hoveredPointId, trackedRegions])

  // Animate camera smoothly to Front / Back view when `view` toggles
  useEffect(() => {
    if (!cameraRef.current || !controlsRef.current) return
    const dist = Math.max(1.15, Math.min(4.0, cameraRef.current.position.distanceTo(controlsRef.current.target)))
    targetCamPosRef.current = new THREE.Vector3(0, controlsRef.current.target.y + 0.04, view === 'front' ? dist : -dist)
  }, [view])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    } catch {
      setWebglUnsupported(true)
      return
    }

    const width = Math.max(240, container.clientWidth || 320)
    const height = Math.max(320, container.clientHeight || 420)
    renderer.setSize(width, height, false)
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.innerHTML = ''
    container.appendChild(renderer.domElement)

    const scene = new THREE.Scene()

    const initialAspect = width / height
    const initialDist = getZoneDistance('full', initialAspect)
    const camera = new THREE.PerspectiveCamera(36, initialAspect, 0.1, 30)
    camera.position.set(0, 0.94, initialDist)
    cameraRef.current = camera

    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 0.90, 0)
    controls.enableDamping = true
    controls.dampingFactor = 0.08
    controls.enablePan = false
    controls.minDistance = 0.95
    controls.maxDistance = 4.2
    controls.minPolarAngle = Math.PI * 0.14
    controls.maxPolarAngle = Math.PI * 0.88
    controls.update()
    controlsRef.current = controls

    const onControlStart = () => {
      targetCamPosRef.current = null
      targetLookAtRef.current = null
    }
    controls.addEventListener('start', onControlStart)

    // Clean clinical studio lighting for crisp matte anatomical form definition
    const hemi = new THREE.HemisphereLight(0xfdfaf5, 0x8b8378, 1.05)
    scene.add(hemi)

    const keyLight = new THREE.DirectionalLight(0xfff9f2, 1.35)
    keyLight.position.set(2.2, 3.3, 2.8)
    keyLight.castShadow = true
    keyLight.shadow.mapSize.set(1024, 1024)
    scene.add(keyLight)

    const fillLight = new THREE.DirectionalLight(0xe5ede8, 0.72)
    fillLight.position.set(-2.4, 2.0, 1.6)
    scene.add(fillLight)

    const backRim = new THREE.DirectionalLight(0xf7efe4, 0.9)
    backRim.position.set(-0.4, 2.5, -2.6)
    scene.add(backRim)

    // Clean architectural plinth base
    const pedestalGeo = new THREE.CylinderGeometry(0.46, 0.5, 0.024, 48)
    const pedestalMat = new THREE.MeshStandardMaterial({ color: 0xe6e0d5, roughness: 0.85, metalness: 0.02 })
    const pedestal = new THREE.Mesh(pedestalGeo, pedestalMat)
    pedestal.position.y = -0.012
    pedestal.receiveShadow = true
    scene.add(pedestal)

    const bodyRoot = new THREE.Group()
    scene.add(bodyRoot)

    const beaconsGroup = new THREE.Group()
    scene.add(beaconsGroup)
    beaconsGroupRef.current = beaconsGroup

    const entries: PointMatEntry[] = []
    const interactiveMeshes: THREE.Mesh[] = []
    const matByPoint = new Map<string, THREE.MeshStandardMaterial>()

    // Matte sculpted clinical clay tones (slightly differentiated subtle warmth for head/skin vs athletic core)
    const SKIN_MATTE = 0xd9cfc2
    const DETAIL_MATTE = 0xcfc4b5
    const JOINT_TONE = 0xd4c9ba

    const getPointMat = (pointId: string, region: BodyRegionId, baseColor = SKIN_MATTE) => {
      const existing = matByPoint.get(pointId)
      if (existing) return existing
      const mat = new THREE.MeshStandardMaterial({
        color: baseColor,
        roughness: 0.62,
        metalness: 0.03,
      })
      matByPoint.set(pointId, mat)
      entries.push({ pointId, region, material: mat, baseColor })
      return mat
    }

    const addPart = (
      geo: THREE.BufferGeometry,
      pointId: string,
      region: BodyRegionId,
      pos: [number, number, number],
      opts?: { rot?: [number, number, number]; scale?: [number, number, number]; baseColor?: number },
    ) => {
      const mat = getPointMat(pointId, region, opts?.baseColor ?? SKIN_MATTE)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.set(...pos)
      if (opts?.rot) mesh.rotation.set(...opts.rot)
      if (opts?.scale) mesh.scale.set(...opts.scale)
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData = { pointId, region, baseScaleZ: mesh.scale.z }
      bodyRoot.add(mesh)
      interactiveMeshes.push(mesh)
      return mesh
    }

    // Helper: create smooth tapered human segment using LatheGeometry
    const makeTaperedGeo = (profile: Array<[number, number]>, segs = 28) => {
      const pts = profile.map(([r, y]) => new THREE.Vector2(r, y))
      const geo = new THREE.LatheGeometry(pts, segs)
      geo.computeVertexNormals()
      return geo
    }

    // 1. SCULPTED HUMAN HEAD, FACE, JAW, NOSE, EARS & SCALP
    // Cranial scalp crown (`scalp`)
    addPart(
      new THREE.SphereGeometry(0.104, 32, 22, 0, Math.PI * 2, 0, Math.PI * 0.56),
      'scalp',
      'hair_scalp',
      [0, 1.69, -0.008],
      { scale: [0.92, 1.02, 1.02], baseColor: DETAIL_MATTE },
    )
    // Sculpted face & cranium (`head_eyes`)
    const headGeo = makeTaperedGeo([
      [0.0, -0.105],
      [0.042, -0.092],
      [0.068, -0.055],
      [0.088, -0.005],
      [0.098, 0.045],
      [0.096, 0.088],
      [0.072, 0.12],
      [0.0, 0.132],
    ])
    addPart(headGeo, 'head_eyes', 'head', [0, 1.64, 0.008], { scale: [0.94, 1.0, 1.03] })

    // Prominent sculpted nose bridge + tip protruding cleanly in +Z for immediate front-view clarity
    addPart(new THREE.BoxGeometry(0.015, 0.042, 0.026), 'head_eyes', 'head', [0, 1.656, 0.107], {
      rot: [-0.24, 0, 0],
    })
    addPart(new THREE.SphereGeometry(0.0115, 14, 12), 'head_eyes', 'head', [0, 1.637, 0.119], {
      scale: [1.05, 0.88, 1.15],
    })

    // Subtle matte facial feature materials (eyes, brows & lip contour) — preserved cleanly so front view is unmistakable
    const eyeScleraMat = new THREE.MeshStandardMaterial({ color: 0xf4efe8, roughness: 0.35, metalness: 0.02 })
    const eyeIrisMat = new THREE.MeshStandardMaterial({ color: 0x2f3b35, roughness: 0.3, metalness: 0.04 })
    const featureToneMat = new THREE.MeshStandardMaterial({ color: 0x7c7267, roughness: 0.65, metalness: 0.02 })

    const addFaceFeature = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      pos: [number, number, number],
      opts?: { rot?: [number, number, number]; scale?: [number, number, number] },
    ) => {
      const m = new THREE.Mesh(geo, mat)
      m.position.set(...pos)
      if (opts?.rot) m.rotation.set(...opts.rot)
      if (opts?.scale) m.scale.set(...opts.scale)
      m.castShadow = true
      m.userData = { pointId: 'head_eyes', region: 'head' as BodyRegionId }
      bodyRoot.add(m)
      interactiveMeshes.push(m)
      return m
    }

    for (const s of [-1, 1] as const) {
      // Sculpted eye whites + dark iris/pupil
      addFaceFeature(new THREE.SphereGeometry(0.0115, 14, 12), eyeScleraMat, [s * 0.031, 1.674, 0.097], {
        scale: [1.22, 0.72, 0.55],
        rot: [0, s * 0.16, 0],
      })
      addFaceFeature(new THREE.SphereGeometry(0.0068, 12, 10), eyeIrisMat, [s * 0.0315, 1.674, 0.1025], {
        scale: [1.0, 1.0, 0.55],
        rot: [0, s * 0.16, 0],
      })
      // Subtle anatomical eyebrow arch
      addFaceFeature(new THREE.CapsuleGeometry(0.0038, 0.024, 6, 10), featureToneMat, [s * 0.033, 1.693, 0.099], {
        rot: [0, s * 0.18, Math.PI / 2 - s * 0.12],
      })
      // Ears on side of head
      addPart(new THREE.CapsuleGeometry(0.011, 0.022, 6, 10), 'head_eyes', 'head', [s * 0.092, 1.655, -0.004], {
        rot: [0.1, 0, s * -0.12],
      })
    }

    // Subtle neutral mouth line for clear anterior orientation
    addFaceFeature(new THREE.CapsuleGeometry(0.0032, 0.028, 6, 10), featureToneMat, [0, 1.606, 0.096], {
      rot: [0, 0, Math.PI / 2],
    })

    // 2. NECK & TRAPEZIUS COLLAR (`neck`)
    const neckGeo = makeTaperedGeo([
      [0.076, -0.08],
      [0.058, -0.035],
      [0.050, 0.02],
      [0.052, 0.075],
    ])
    addPart(neckGeo, 'neck', 'neck_throat', [0, 1.49, -0.004], { scale: [1.0, 1.0, 0.94] })
    // Gentle trapezius slopes leading into shoulders
    for (const s of [-1, 1] as const) {
      addPart(new THREE.CapsuleGeometry(0.032, 0.095, 8, 14), 'neck', 'neck_throat', [s * 0.085, 1.445, -0.014], {
        rot: [0, 0, Math.PI / 2 - s * 0.34],
        scale: [1, 1, 0.72],
      })
    }

    // 3. SCULPTED ANATOMICAL TORSO: CHEST, ABDOMEN, PELVIS + UPPER/LOWER BACK
    // Anterior Chest (`chest`) - sculpted ribcage, clavicles & pectoral definition
    const chestTorsoGeo = makeTaperedGeo([
      [0.145, -0.13],
      [0.156, -0.05],
      [0.172, 0.04],
      [0.168, 0.105],
      [0.118, 0.145],
      [0.072, 0.16],
    ])
    addPart(chestTorsoGeo, 'chest', 'chest', [0, 1.31, 0.015], { scale: [1.06, 1.0, 0.62] })
    for (const s of [-1, 1] as const) {
      // Natural chest pectoral contour & collarbone ridge
      addPart(new THREE.SphereGeometry(0.078, 22, 16), 'chest', 'chest', [s * 0.074, 1.335, 0.056], {
        scale: [1.04, 0.84, 0.45],
      })
      addPart(new THREE.CapsuleGeometry(0.011, 0.125, 6, 12), 'chest', 'chest', [s * 0.095, 1.425, 0.042], {
        rot: [0.06, s * 0.14, Math.PI / 2 - s * 0.08],
      })
    }

    // Upper Back & Shoulder Blades (`upper_back`) - positioned cleanly on posterior torso
    addPart(chestTorsoGeo, 'upper_back', 'upper_back', [0, 1.31, -0.022], { scale: [1.03, 0.99, 0.56] })
    for (const s of [-1, 1] as const) {
      addPart(new THREE.SphereGeometry(0.068, 18, 14), 'upper_back', 'upper_back', [s * 0.075, 1.345, -0.062], {
        scale: [0.92, 1.2, 0.42],
        rot: [0, 0, s * -0.12],
      })
    }

    // Abdomen & Natural Waist (`abdomen`)
    const abdomenGeo = makeTaperedGeo([
      [0.144, -0.11],
      [0.132, -0.03],
      [0.136, 0.05],
      [0.148, 0.115],
    ])
    addPart(abdomenGeo, 'abdomen', 'abdomen', [0, 1.08, 0.014], { scale: [1.02, 1.0, 0.62] })

    // Lower Back & Lumbar Curve (`lower_back`)
    addPart(abdomenGeo, 'lower_back', 'lower_back', [0, 1.08, -0.022], { scale: [1.0, 0.99, 0.54] })

    // Pelvis & Hip Bridge (`pelvis`)
    const pelvisGeo = makeTaperedGeo([
      [0.128, -0.085],
      [0.158, -0.02],
      [0.156, 0.05],
      [0.144, 0.09],
    ])
    addPart(pelvisGeo, 'pelvis', 'pelvis', [0, 0.895, -0.003], { scale: [1.04, 1.0, 0.65] })

    // 4. RECOGNIZABLE ARMS: SHOULDER -> UPPER ARM -> ELBOW -> FOREARM -> WRIST -> HAND & FINGERS
    const buildArm = (side: 'left' | 'right', sign: 1 | -1) => {
      const region: BodyRegionId = side === 'left' ? 'left_arm' : 'right_arm'
      const pShoulder = `${side}_shoulder`
      const pUpper = `${side}_upper_arm`
      const pElbow = `${side}_elbow`
      const pForearm = `${side}_forearm`
      const pWrist = `${side}_wrist`
      const pHand = `${side}_hand`

      // Deltoid Shoulder Cap (anatomically sculpted rounded cap)
      addPart(new THREE.SphereGeometry(0.062, 22, 18), pShoulder, region, [sign * 0.215, 1.39, 0], {
        scale: [0.95, 1.08, 0.92],
        baseColor: JOINT_TONE,
      })

      // Upper Arm (tapered deltoid insertion -> bicep -> elbow)
      const upperArmGeo = makeTaperedGeo([
        [0.038, -0.135],
        [0.044, -0.05],
        [0.052, 0.03],
        [0.049, 0.125],
      ])
      addPart(upperArmGeo, pUpper, region, [sign * 0.252, 1.245, 0.002], {
        rot: [0, 0, sign * 0.13],
        scale: [0.96, 1, 1.04],
      })

      // Elbow Joint
      addPart(new THREE.SphereGeometry(0.038, 18, 14), pElbow, region, [sign * 0.276, 1.102, -0.002], {
        scale: [0.96, 1.05, 0.96],
        baseColor: JOINT_TONE,
      })

      // Forearm (muscular upper forearm tapering cleanly down to wrist)
      const forearmGeo = makeTaperedGeo([
        [0.025, -0.125],
        [0.031, -0.04],
        [0.040, 0.045],
        [0.037, 0.115],
      ])
      addPart(forearmGeo, pForearm, region, [sign * 0.292, 0.975, 0.018], {
        rot: [-0.14, 0, sign * 0.08],
        scale: [0.95, 1, 1.02],
      })

      // Distinct Wrist Joint Segment (explicitly clickable!)
      addPart(new THREE.CylinderGeometry(0.024, 0.026, 0.044, 18), pWrist, region, [sign * 0.304, 0.855, 0.034], {
        rot: [-0.14, 0, sign * 0.06],
        scale: [1.06, 1, 0.84],
        baseColor: JOINT_TONE,
      })

      // Sculpted Palm + Thumb + Individual Fingers (`hand`)
      addPart(new THREE.BoxGeometry(0.044, 0.072, 0.020), pHand, region, [sign * 0.308, 0.795, 0.044], {
        rot: [-0.12, sign * 0.18, sign * 0.04],
      })
      // Palm bevel cushion
      addPart(new THREE.SphereGeometry(0.024, 14, 12), pHand, region, [sign * 0.308, 0.795, 0.044], {
        scale: [0.95, 1.5, 0.45],
      })
      // Thumb
      addPart(new THREE.CapsuleGeometry(0.0075, 0.034, 6, 10), pHand, region, [sign * 0.282, 0.79, 0.056], {
        rot: [-0.25, 0, sign * 0.48],
      })
      // 4 Fingers
      for (let f = 0; f < 4; f++) {
        const fingerOffset = (f - 1.5) * 0.011
        const fingerLen = f === 1 ? 0.048 : f === 3 ? 0.034 : 0.042
        addPart(
          new THREE.CapsuleGeometry(0.0052, fingerLen, 6, 8),
          pHand,
          region,
          [sign * 0.308 + fingerOffset, 0.735 + (f === 3 ? 0.006 : 0), 0.05],
          { rot: [-0.1, 0, 0] },
        )
      }
    }
    buildArm('left', 1)
    buildArm('right', -1)

    // 5. RECOGNIZABLE LEGS: THIGH -> KNEE -> CALF/SHIN -> ANKLE -> FOOT & TOES
    const buildLeg = (side: 'left' | 'right', sign: 1 | -1) => {
      const legRegion: BodyRegionId = side === 'left' ? 'left_leg' : 'right_leg'
      const pThigh = `${side}_thigh`
      const pKnee = `${side}_knee`
      const pCalf = `${side}_calf`
      const pAnkle = `${side}_ankle`
      const pFoot = `${side}_foot`

      // Sculpted Thigh (wider gluteal/quad top tapering toward knee)
      const thighGeo = makeTaperedGeo([
        [0.052, -0.17],
        [0.062, -0.07],
        [0.076, 0.05],
        [0.082, 0.155],
        [0.072, 0.19],
      ])
      addPart(thighGeo, pThigh, legRegion, [sign * 0.098, 0.665, 0.004], {
        rot: [0, 0, sign * -0.03],
        scale: [0.96, 1, 1.04],
      })

      // Distinct Knee Joint + Patella Contour
      addPart(new THREE.SphereGeometry(0.051, 20, 16), pKnee, legRegion, [sign * 0.094, 0.47, 0.008], {
        scale: [0.98, 1.05, 1.02],
        baseColor: JOINT_TONE,
      })
      addPart(new THREE.SphereGeometry(0.025, 14, 12), pKnee, legRegion, [sign * 0.094, 0.474, 0.044], {
        scale: [1, 1.15, 0.55],
        baseColor: DETAIL_MATTE,
      })

      // Sculpted Calf / Shin (anatomical gastrocnemius curve tapering cleanly to ankle)
      const calfGeo = makeTaperedGeo([
        [0.032, -0.175],
        [0.038, -0.10],
        [0.052, 0.02],
        [0.053, 0.09],
        [0.047, 0.165],
      ])
      addPart(calfGeo, pCalf, legRegion, [sign * 0.094, 0.275, -0.004], {
        scale: [0.94, 1, 1.06],
      })

      // Distinct Ankle Joint (`feet_toes`)
      addPart(new THREE.CylinderGeometry(0.032, 0.034, 0.055, 18), pAnkle, 'feet_toes', [sign * 0.094, 0.088, 0.002], {
        baseColor: JOINT_TONE,
      })

      // Sculpted Foot Arch, Heel & 5 Toes (`feet_toes`)
      addPart(new THREE.CapsuleGeometry(0.034, 0.095, 10, 18), pFoot, 'feet_toes', [sign * 0.094, 0.034, 0.044], {
        rot: [Math.PI / 2, 0, 0],
        scale: [1.05, 1, 0.58],
      })
      addPart(new THREE.SphereGeometry(0.032, 14, 12), pFoot, 'feet_toes', [sign * 0.094, 0.036, -0.01], {
        scale: [0.96, 0.9, 1.05],
      })
      for (let tIdx = 0; tIdx < 5; tIdx++) {
        const innerOffset = (tIdx - 2) * 0.013 * sign
        const radius = tIdx === 0 ? 0.0105 : 0.007
        addPart(new THREE.CapsuleGeometry(radius, 0.018, 6, 8), pFoot, 'feet_toes', [
          sign * 0.094 - innerOffset,
          0.022,
          0.112 - tIdx * 0.004,
        ], { rot: [Math.PI / 2, 0, 0] })
      }
    }
    buildLeg('left', 1)
    buildLeg('right', -1)

    // 6. SUBTLE JOINT & ANATOMICAL PINPOINT HOTSPOT MARKERS (visually guide users to exact points like Wrist, Elbow, Shoulder, Knee, Ankle)
    const hotspotGroup = new THREE.Group()
    scene.add(hotspotGroup)
    const hotspotPts = BODY_POINTS.filter((p) =>
      [
        'left_shoulder', 'left_elbow', 'left_wrist',
        'right_shoulder', 'right_elbow', 'right_wrist',
        'left_knee', 'left_ankle', 'right_knee', 'right_ankle',
        'chest', 'abdomen', 'lower_back', 'neck',
      ].includes(p.pointId),
    )
    for (const pt of hotspotPts) {
      const dotMat = new THREE.MeshStandardMaterial({
        color: 0x527a66,
        emissive: 0x254c3b,
        emissiveIntensity: 0.18,
        transparent: true,
        opacity: 0.36,
        roughness: 0.35,
      })
      const dot = new THREE.Mesh(new THREE.SphereGeometry(0.011, 12, 10), dotMat)
      dot.position.set(...pt.markerPos)
      dot.userData = { pointId: pt.pointId, region: pt.region }
      hotspotGroup.add(dot)
      interactiveMeshes.push(dot)
      jointHotspotsRef.current.set(pt.pointId, dot)
    }

    matEntriesRef.current = entries

    // Raycasting for precise sub-part hover & click selection
    const raycaster = new THREE.Raycaster()
    const pointer = new THREE.Vector2()
    let downX = 0
    let downY = 0

    const updatePointer = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect()
      pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1
      pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1
    }

    const pickHit = (clientX: number, clientY: number): { pointId: string; region: BodyRegionId } | null => {
      updatePointer(clientX, clientY)
      raycaster.setFromCamera(pointer, camera)
      const hits = raycaster.intersectObjects(interactiveMeshes, false)
      const hitData = hits[0]?.object?.userData
      if (!hitData?.pointId || !hitData?.region) return null
      return { pointId: hitData.pointId as string, region: hitData.region as BodyRegionId }
    }

    const onPointerMove = (e: PointerEvent) => {
      const hit = pickHit(e.clientX, e.clientY)
      const nextId = hit?.pointId || null
      if (nextId !== hoveredPointRef.current) {
        hoveredPointRef.current = nextId
        setHoveredPointId(nextId)
      }
      renderer.domElement.style.cursor = hit ? 'pointer' : 'grab'
    }

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX
      downY = e.clientY
    }

    const onPointerUp = (e: PointerEvent) => {
      const dist = Math.hypot(e.clientX - downX, e.clientY - downY)
      if (dist > 6) return
      const hit = pickHit(e.clientX, e.clientY)
      if (!hit) return
      const pt = POINT_MAP.get(hit.pointId)
      if (pt) handlePointActivation(pt)
    }

    const onPointerLeave = () => {
      hoveredPointRef.current = null
      setHoveredPointId(null)
    }

    renderer.domElement.addEventListener('pointermove', onPointerMove)
    renderer.domElement.addEventListener('pointerdown', onPointerDown)
    renderer.domElement.addEventListener('pointerup', onPointerUp)
    renderer.domElement.addEventListener('pointerleave', onPointerLeave)

    let hadZeroSize = container.clientWidth === 0 || container.clientHeight === 0
    const ro = new ResizeObserver(() => {
      if (!container) return
      const cw = container.clientWidth
      const ch = container.clientHeight
      if (cw <= 0 || ch <= 0) {
        hadZeroSize = true
        return
      }
      const w = Math.max(240, cw)
      const h = Math.max(320, ch)
      const aspect = w / h
      camera.aspect = aspect
      camera.updateProjectionMatrix()
      renderer.setSize(w, h, false)
      if (hadZeroSize) {
        hadZeroSize = false
        const zSign = camera.position.z >= 0 ? 1 : -1
        camera.position.set(0, 0.94, zSign * getZoneDistance('full', aspect))
        controls.target.set(0, 0.90, 0)
        controls.update()
      }
    })
    ro.observe(container)

    let animId = 0
    const clock = new THREE.Clock()
    const animate = () => {
      animId = requestAnimationFrame(animate)
      const elapsed = clock.getElapsedTime()

      // Subtle living breathing motion in chest
      const breath = 1 + Math.sin(elapsed * 1.4) * 0.01
      bodyRoot.children.forEach((child) => {
        if (child.userData?.pointId === 'chest' && typeof child.userData.baseScaleZ === 'number') {
          child.scale.z = child.userData.baseScaleZ * breath
        }
      })

      // Keep pain beacon rings facing the camera & gently pulsing
      if (beaconsGroupRef.current) {
        const pulse = 1 + Math.sin(elapsed * 4) * 0.14
        beaconsGroupRef.current.children.forEach((ring) => {
          ring.quaternion.copy(camera.quaternion)
          ring.scale.setScalar(pulse)
        })
      }

      if (targetLookAtRef.current) {
        controls.target.lerp(targetLookAtRef.current, 0.14)
        if (controls.target.distanceTo(targetLookAtRef.current) < 0.015) {
          controls.target.copy(targetLookAtRef.current)
          targetLookAtRef.current = null
        }
      }

      if (targetCamPosRef.current) {
        camera.position.lerp(targetCamPosRef.current, 0.14)
        if (camera.position.distanceTo(targetCamPosRef.current) < 0.02) {
          camera.position.copy(targetCamPosRef.current)
          targetCamPosRef.current = null
        }
      }

      controls.update()
      renderer.render(scene, camera)
    }
    animate()

    return () => {
      cancelAnimationFrame(animId)
      ro.disconnect()
      controls.removeEventListener('start', onControlStart)
      renderer.domElement.removeEventListener('pointermove', onPointerMove)
      renderer.domElement.removeEventListener('pointerdown', onPointerDown)
      renderer.domElement.removeEventListener('pointerup', onPointerUp)
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave)
      controls.dispose()
      renderer.dispose()
    }
  }, [])

  function zoom(factor: number) {
    if (!cameraRef.current || !controlsRef.current) return
    targetCamPosRef.current = null
    targetLookAtRef.current = null
    const offset = cameraRef.current.position.clone().sub(controlsRef.current.target)
    const nextDist = Math.max(0.95, Math.min(4.2, offset.length() * factor))
    offset.setLength(nextDist)
    cameraRef.current.position.copy(controlsRef.current.target).add(offset)
    controlsRef.current.update()
  }

  function focusZone(zoneKey: string) {
    const z = ZONE_CAMERA_TARGETS[zoneKey]
    if (!z || !cameraRef.current || !controlsRef.current) return
    setActiveZone(zoneKey)
    const dist = getZoneDistance(zoneKey, cameraRef.current.aspect || 0.85)
    targetLookAtRef.current = new THREE.Vector3(z.targetX ?? 0, z.targetY, 0)
    targetCamPosRef.current = new THREE.Vector3(z.targetX ?? 0, z.targetY + 0.04, view === 'front' ? dist : -dist)
  }

  function resetCamera() {
    focusZone('full')
  }

  if (webglUnsupported) {
    return (
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-secondary/20 p-5 text-center">
        <p className="text-sm font-medium text-foreground">Interactive 3D view requires WebGL in this browser.</p>
        <p className="text-xs text-muted-foreground">Use the anatomical region selector buttons below to continue your symptom check.</p>
        <div className="flex flex-wrap justify-center gap-1.5 pt-2">
          {BODY_REGIONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => onToggle(r.id)}
              className={cn(
                'rounded-full border px-3 py-1 text-xs font-medium',
                selected.includes(r.id) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card',
              )}
            >
              {tr(r.label)}
            </button>
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-border bg-gradient-to-b from-secondary/35 via-card to-secondary/20">
      <div
        ref={mountRef}
        className="h-[min(54dvh,470px)] min-h-[350px] w-full touch-none select-none lg:h-[490px]"
        aria-label="Interactive 3D anatomical human body model"
      />

      {/* Top HUD: live hovered pinpoint or view status */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 flex max-w-[calc(100%-3.75rem)] flex-wrap gap-1.5 sm:left-3 sm:top-3">
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-card/95 px-2.5 py-1 text-[11px] font-medium text-primary shadow-sm backdrop-blur">
          <Crosshair className="size-3.5 shrink-0 text-primary" />
          <span className="truncate">
            {hoveredPoint
              ? `${tr(hoveredPoint.label)} · ${tr(getRegionLabel(hoveredPoint.region))}`
              : activePointIds.length > 0
                ? `${tr('Pain point')}: ${activePointIds.map((pid) => tr(POINT_MAP.get(pid)?.label || pid)).join(', ')}`
                : `3D · ${view === 'front' ? t('sym.frontView') : t('sym.backView')}`}
          </span>
        </span>
        {trackedRegions.length > 0 && (
          <span className="rounded-full border border-primary/20 bg-secondary/90 px-2 py-1 text-[10px] font-medium text-primary shadow-sm backdrop-blur">
            {tr('Body Tracking')}: {trackedRegions.length}
          </span>
        )}
      </div>

      {/* Camera zoom & reset controls */}
      <div className="absolute right-2.5 top-2.5 flex flex-col gap-1.5 sm:right-3 sm:top-3">
        <button
          type="button"
          onClick={() => zoom(0.84)}
          aria-label="Zoom in 3D body"
          className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-sm backdrop-blur hover:border-primary/40 hover:text-primary"
        >
          <ZoomIn className="size-4" />
        </button>
        <button
          type="button"
          onClick={() => zoom(1.18)}
          aria-label="Zoom out 3D body"
          className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-sm backdrop-blur hover:border-primary/40 hover:text-primary"
        >
          <ZoomOut className="size-4" />
        </button>
        <button
          type="button"
          onClick={resetCamera}
          aria-label="Reset 3D camera"
          className="flex size-9 cursor-pointer items-center justify-center rounded-full border border-border bg-card/95 text-foreground shadow-sm backdrop-blur hover:border-primary/40 hover:text-primary"
        >
          <RotateCcw className="size-4" />
        </button>
      </div>

      {/* Camera Focus Zones (horizontal swipe on mobile, wrapped on desktop) */}
      <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto border-t border-border/60 bg-card/95 px-3 py-2 backdrop-blur lg:flex-wrap lg:justify-center">
        {Object.entries(ZONE_CAMERA_TARGETS).map(([k, cfg]) => (
          <button
            key={k}
            type="button"
            onClick={() => focusZone(k)}
            className={cn(
              'shrink-0 cursor-pointer rounded-full border px-3 py-1 text-[11px] font-medium transition',
              activeZone === k
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-card text-muted-foreground hover:border-primary/40 hover:text-primary',
            )}
          >
            {tr(cfg.label)}
          </button>
        ))}
      </div>

      {/* Exact Pain-Point Pinpoint Selector (horizontal swipe rail on mobile, wrapped on desktop) */}
      <div className="flex flex-col gap-1.5 border-t border-border/60 bg-secondary/25 px-3 py-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-primary">
            {tr('Pinpoint Pain Location')}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {tr('Tap body or pick exact joint / part')}
          </span>
        </div>
        <div className="no-scrollbar flex flex-nowrap gap-1.5 overflow-x-auto pb-0.5 lg:flex-wrap">
          {quickPinpoints.map((pt) => {
            const isSel = activePointIds.includes(pt.pointId)
            return (
              <button
                key={pt.pointId}
                type="button"
                onClick={() => handlePointActivation(pt)}
                onMouseEnter={() => {
                  hoveredPointRef.current = pt.pointId
                  setHoveredPointId(pt.pointId)
                }}
                onMouseLeave={() => {
                  hoveredPointRef.current = null
                  setHoveredPointId(null)
                }}
                className={cn(
                  'shrink-0 cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-medium transition',
                  isSel
                    ? 'border-[#c9553d] bg-[#c9553d] text-white shadow-sm'
                    : 'border-border bg-card text-foreground hover:border-primary/50 hover:text-primary',
                )}
              >
                {tr(pt.label)}
              </button>
            )
          })}
        </div>
      </div>

      <p className="pointer-events-none hidden border-t border-border/60 bg-card/85 px-3 py-1.5 text-center text-[11px] text-muted-foreground backdrop-blur sm:block">
        {t('sym.view3dHint')}
      </p>
    </div>
  )
}
