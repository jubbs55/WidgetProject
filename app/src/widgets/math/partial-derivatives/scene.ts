import {
  AmbientLight, BufferAttribute, BufferGeometry, Color, DirectionalLight, DoubleSide,
  Group, InstancedBufferAttribute, LineBasicMaterial, LineLoop, LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial,
  OrthographicCamera, Scene, SphereGeometry, Spherical, Vector3, WebGLRenderer,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js'
import { niceStep } from '../../../utils/plane'
import { axisScale, nearbyPoints, surfacePoint, tangentSegment } from './math'
import type { Point, Preset, Slice, Vertex } from './math'

export type Layers = Record<'plane' | 'trace' | 'tangent' | 'axes', boolean>

export type PlotState = {
  preset: Preset
  slice: Slice
  point: Point
  trace: Vertex[]
  layers: Layers
}

const colors = {
  x: '--hw-brand-red',
  y: '--hw-brand-gold',
  ink: '--hw-brand-black',
  surface: '--hw-secondary-khaki',
  neutral: '--hw-secondary-black',
}

function transform(preset: Preset) {
  const [sx, sy, sz] = axisScale(preset)
  const midpoint = (preset.height[0] + preset.height[1]) / 2
  return ([x, y, z]: Vertex): Vertex => [x * sx, (z - midpoint) * sz, -y * sy]
}

function surfaceGeometry(preset: Preset, surface: Slice['surface']) {
  const side = 65
  const vertices = new Float32Array(side * side * 3)
  const indices: number[] = []
  const map = transform(preset)
  const [x0, x1] = preset.domain.x
  const [y0, y1] = preset.domain.y
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      const index = row * side + col
      const point = { x: x0 + (x1 - x0) * col / (side - 1), y: y0 + (y1 - y0) * row / (side - 1) }
      vertices.set(map(surfacePoint(preset, surface, point)), index * 3)
      if (row < side - 1 && col < side - 1) {
        indices.push(index, index + 1, index + side, index + 1, index + side + 1, index + side)
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

function wideStroke(capacity: number, width: number, order: number, dashed = false) {
  const positions = new Float32Array(capacity * 6)
  const geometry = new LineSegmentsGeometry().setPositions(positions)
  const distances = new Float32Array(capacity)
  const distanceEnd = new InstancedBufferAttribute(distances, 1)
  // The tangent strokes are individual segments. Each dash pattern starts at zero.
  geometry.setAttribute('instanceDistanceStart', new InstancedBufferAttribute(new Float32Array(capacity), 1))
  geometry.setAttribute('instanceDistanceEnd', distanceEnd)
  const material = new LineMaterial({
    linewidth: width, dashed, dashSize: 0.16, gapSize: 0.10, transparent: true, depthTest: false, depthWrite: false,
  })
  const line = new LineSegments2(geometry, material)
  line.frustumCulled = false
  line.renderOrder = order

  return {
    line, geometry, material,
    update(points: Vertex[]) {
      for (let index = 0; index + 1 < points.length; index++) {
        const start = points[index]
        const end = points[index + 1]
        positions.set(start, index * 6)
        positions.set(end, index * 6 + 3)
        if (dashed) distances[index] = Math.hypot(end[0] - start[0], end[1] - start[1], end[2] - start[2])
      }
      geometry.instanceCount = Math.max(0, points.length - 1)
      geometry.attributes.instanceStart.needsUpdate = true
      if (dashed) distanceEnd.needsUpdate = true
    },
  }
}

export type CameraAction = 'left' | 'right' | 'up' | 'down' | 'in' | 'out' | 'reset'

export function createPlot(host: HTMLDivElement, onUnavailable: () => void) {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true })
  renderer.domElement.className = 'pd-canvas'
  renderer.domElement.setAttribute('aria-hidden', 'true')
  host.append(renderer.domElement)

  const styles = getComputedStyle(host)
  const token = (name: keyof typeof colors) => new Color(styles.getPropertyValue(colors[name]).trim())
  const palette = { x: token('x'), y: token('y'), ink: token('ink'), neutral: token('neutral') }
  const scene = new Scene()
  const camera = new OrthographicCamera(-7, 7, 7, -7, 0.1, 80)
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enablePan = false
  controls.minZoom = 0.75
  controls.maxZoom = 3
  controls.minPolarAngle = 0.08
  controls.maxPolarAngle = Math.PI - 0.08

  const light = new DirectionalLight(0xffffff, 2)
  light.position.set(3, 8, 5)
  scene.add(new AmbientLight(0xffffff, 1.5), light)

  const mesh = new Mesh(new BufferGeometry(), new MeshLambertMaterial({ color: token('surface'), side: DoubleSide }))
  scene.add(mesh)
  const surfaces = new Map<Slice['surface'], BufferGeometry>()

  const planeCorners = new BufferAttribute(new Float32Array(12), 3)
  const planeGeometry = new BufferGeometry().setAttribute('position', planeCorners)
  planeGeometry.setIndex([0, 1, 2, 0, 2, 3])
  const plane = new Mesh(planeGeometry, new MeshBasicMaterial({
    color: palette.neutral, opacity: 0.2, transparent: true, depthWrite: false, side: DoubleSide,
  }))
  const edgeGeometry = new BufferGeometry().setAttribute('position', planeCorners)
  const planeEdge = new LineLoop(edgeGeometry, new LineBasicMaterial())
  const planeGroup = new Group().add(plane, planeEdge)
  plane.frustumCulled = false
  planeEdge.frustumCulled = false
  scene.add(planeGroup)

  const trace = wideStroke(161, 3, 4)
  const traceBorder = new LineSegments2(trace.geometry, new LineMaterial({
    color: palette.ink, linewidth: 5, transparent: true, depthTest: false, depthWrite: false,
  }))
  traceBorder.renderOrder = 3
  traceBorder.frustumCulled = false
  const tangent = wideStroke(1, 4, 6, true)
  const tangentBorder = new LineSegments2(tangent.geometry, new LineMaterial({
    color: palette.ink, linewidth: 6, dashed: true, dashSize: 0.16, gapSize: 0.10,
    transparent: true, depthTest: false, depthWrite: false,
  }))
  tangentBorder.renderOrder = 5
  tangentBorder.frustumCulled = false
  const neighbors = [wideStroke(1, 2, 2), wideStroke(1, 2, 2)]
  neighbors.forEach(({ material }) => {
    material.color.copy(palette.neutral)
    material.opacity = 0.5
    material.depthTest = true
  })
  scene.add(traceBorder, trace.line, tangentBorder, tangent.line, ...neighbors.map(({ line }) => line))

  const marker = new Mesh(new SphereGeometry(0.095, 14, 10), new MeshBasicMaterial({
    color: palette.ink, transparent: true, depthTest: false, depthWrite: false,
  }))
  const markerRim = new Mesh(new SphereGeometry(0.13, 14, 10), new MeshBasicMaterial({
    color: 0xffffff, transparent: true, depthTest: false, depthWrite: false,
  }))
  markerRim.renderOrder = 7
  marker.renderOrder = 8
  const pointMarker = new Group().add(markerRim, marker)
  scene.add(pointMarker)

  const axes = new Group()
  const axesMaterials = [palette.x, palette.y, palette.ink].map(color => new LineBasicMaterial({ color }))
  const gridMaterial = new LineBasicMaterial({ color: palette.neutral, transparent: true, opacity: 0.2, depthWrite: false })
  scene.add(axes)
  const labels = (['x', 'y', 'z'] as const).map(axis => {
    const element = document.createElement('span')
    element.className = `pd-axis-label pd-axis-label--${axis}`
    element.textContent = axis
    element.setAttribute('aria-hidden', 'true')
    host.append(element)
    return { element, position: new Vector3() }
  })
  const screen = new Vector3()

  let activePreset: Preset | undefined
  let activeSurface: Slice['surface'] | undefined
  let pending: PlotState | undefined
  let frame = 0
  let width = 0
  let height = 0

  function moveCamera(action: CameraAction) {
    if (action === 'reset') {
      controls.target.set(0, 0, 0)
      camera.position.set(10, 8, 12)
      camera.zoom = 1
    } else if (action === 'in' || action === 'out') {
      const factor = action === 'in' ? 1.2 : 1 / 1.2
      camera.zoom = Math.min(controls.maxZoom, Math.max(controls.minZoom, camera.zoom * factor))
    } else {
      const orbit = new Spherical().setFromVector3(camera.position)
      if (action === 'left' || action === 'right') orbit.theta += action === 'left' ? -0.22 : 0.22
      else orbit.phi += action === 'up' ? -0.18 : 0.18
      orbit.phi = Math.min(controls.maxPolarAngle, Math.max(controls.minPolarAngle, orbit.phi))
      camera.position.setFromSpherical(orbit)
    }
    camera.updateProjectionMatrix()
    controls.update()
    schedule()
  }

  function clearAxes() {
    for (const child of [...axes.children]) {
      if (child instanceof LineSegments) child.geometry.dispose()
      axes.remove(child)
    }
  }

  function buildAxes(preset: Preset) {
    clearAxes()
    const map = transform(preset)
    const [x0, x1] = preset.domain.x
    const [y0, y1] = preset.domain.y
    const [z0, z1] = preset.height
    const endpoints: Vertex[] = [[x1, 0, 0], [0, y1, 0], [0, 0, z1]]
    const starts: Vertex[] = [[x0, 0, 0], [0, y0, 0], [0, 0, z0]]
    const grid: Vertex[] = []
    const xStep = niceStep(x1 - x0, 8)
    const yStep = niceStep(y1 - y0, 8)
    for (let value = x0; value <= x1 + 1e-8; value += xStep) {
      grid.push([value, y0, z0], [value, y1, z0])
    }
    for (let value = y0; value <= y1 + 1e-8; value += yStep) {
      grid.push([x0, value, z0], [x1, value, z0])
    }
    const makeLines = (points: Vertex[], material: LineBasicMaterial) => {
      const geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(
        new Float32Array(points.flatMap(map)), 3,
      ))
      axes.add(new LineSegments(geometry, material))
    }
    makeLines(grid, gridMaterial)
    endpoints.forEach((end, index) => {
      makeLines([starts[index], end], axesMaterials[index])
      labels[index].position.set(...map(end))
    })
  }

  function apply({ preset, slice, point, trace: samples, layers }: PlotState) {
    if (activePreset !== preset) {
      for (const geometry of surfaces.values()) geometry.dispose()
      surfaces.clear()
      activePreset = preset
      buildAxes(preset)
      moveCamera('reset')
      activeSurface = undefined
    }
    if (activeSurface !== slice.surface) {
      let geometry = surfaces.get(slice.surface)
      if (!geometry) {
        geometry = surfaceGeometry(preset, slice.surface)
        surfaces.set(slice.surface, geometry)
      }
      if (!activeSurface && mesh.geometry.getAttribute('position') === undefined) mesh.geometry.dispose()
      mesh.geometry = geometry
      activeSurface = slice.surface
    }
    const map = transform(preset)
    const [lo, hi] = preset.domain[slice.axis]
    const [bottom, top] = preset.height
    const corners: Vertex[] = slice.axis === 'x'
      ? [[lo, point.y, bottom], [hi, point.y, bottom], [hi, point.y, top], [lo, point.y, top]]
      : [[point.x, lo, bottom], [point.x, hi, bottom], [point.x, hi, top], [point.x, lo, top]]
    corners.forEach((corner, index) => planeCorners.setXYZ(index, ...map(corner)))
    planeCorners.needsUpdate = true
    const directionColor = palette[slice.axis]
    planeEdge.material.color.copy(directionColor)
    trace.material.color.copy(directionColor)
    tangent.material.color.copy(directionColor)
    trace.update(samples.map(map))
    tangent.update(tangentSegment(preset, slice, point).map(map))
    if (slice.nearbyAxis && layers.tangent) {
      const points = nearbyPoints(point, slice.nearbyAxis, preset.domain[slice.nearbyAxis])
      points.forEach((neighbor, index) => neighbors[index].update(tangentSegment(preset, slice, neighbor, 1.7).map(map)))
    }
    pointMarker.position.set(...map(surfacePoint(preset, slice.surface, point)))
    axes.visible = layers.axes
    planeGroup.visible = layers.plane
    trace.line.visible = traceBorder.visible = layers.trace
    tangent.line.visible = tangentBorder.visible = layers.tangent
    neighbors.forEach(({ line }) => { line.visible = Boolean(slice.nearbyAxis && layers.tangent) })
  }

  function render() {
    if (pending) {
      const next = pending
      pending = undefined
      apply(next)
    }
    renderer.render(scene, camera)
    labels.forEach(({ element, position }) => {
      element.hidden = !axes.visible
      screen.copy(position).project(camera)
      element.style.left = `${(screen.x + 1) * width / 2}px`
      element.style.top = `${(1 - screen.y) * height / 2}px`
    })
    frame = 0
  }

  function schedule() {
    if (!frame) frame = requestAnimationFrame(render)
  }

  function resize() {
    width = host.clientWidth
    height = host.clientHeight
    if (!width || !height) return
    const aspect = width / height
    const halfHeight = 6.5 / Math.min(1, aspect)
    camera.left = -halfHeight * aspect
    camera.right = halfHeight * aspect
    camera.top = halfHeight
    camera.bottom = -halfHeight
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height, false)
    schedule()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(host)
  controls.addEventListener('change', schedule)
  renderer.domElement.addEventListener('webglcontextlost', onUnavailable)
  moveCamera('reset')
  resize()

  return {
    update(state: PlotState) {
      pending = state
      schedule()
    },
    moveCamera,
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      controls.removeEventListener('change', schedule)
      controls.dispose()
      renderer.domElement.removeEventListener('webglcontextlost', onUnavailable)
      const geometries = new Set<BufferGeometry>(surfaces.values())
      scene.traverse(object => {
        if (object instanceof Mesh || object instanceof LineSegments2 || object instanceof LineSegments || object instanceof LineLoop) {
          geometries.add(object.geometry)
          const materials = Array.isArray(object.material) ? object.material : [object.material]
          materials.forEach(material => material.dispose())
        }
      })
      geometries.forEach(geometry => geometry.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
      labels.forEach(({ element }) => element.remove())
      renderer.domElement.remove()
    },
  }
}
