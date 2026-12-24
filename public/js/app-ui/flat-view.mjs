/**
 * FlatView — a VR180 side-by-side video drawn as a normal flat picture that can
 * be turned by dragging.
 *
 * It covers its positioned parent and draws the frames of a `<video>` the
 * caller owns, so any player controls keep working on that element.
 *
 * @module app-ui/flat-view
 */
import { html } from 'htm/preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { log } from '../custom-ui/logger.mjs'

const FIELD_OF_VIEW = 90
/** Turning further would show mostly the black behind the camera. */
const MAX_YAW = 45
const MAX_PITCH = 60
const KEY_STEP = 5
const KEYS = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, KEY_STEP],
  ArrowDown: [0, -KEY_STEP],
}
const AHEAD = { yaw: 0, pitch: 0 }

const FILL = { position: 'absolute', inset: 0, width: '100%', height: '100%' }

const VERTEX_SHADER = `
attribute vec2 corner;
varying vec2 screen;
void main() {
  screen = corner;
  gl_Position = vec4(corner, 0.0, 1.0);
}`

// The left half of the frame is one eye: 180 by 180 degrees, equirectangular.
const FRAGMENT_SHADER = `
precision highp float;
const float PI = 3.14159265359;
varying vec2 screen;
uniform sampler2D frame;
uniform vec2 extent; // half the picture's size at distance 1
uniform vec2 turn;   // yaw, pitch
uniform float edge;  // half a texel, keeps the other eye out
void main() {
  vec3 ray = normalize(vec3(screen * extent, 1.0));
  float cp = cos(turn.y), sp = sin(turn.y);
  ray = vec3(ray.x, cp * ray.y + sp * ray.z, cp * ray.z - sp * ray.y);
  float cy = cos(turn.x), sy = sin(turn.x);
  ray = vec3(cy * ray.x + sy * ray.z, ray.y, cy * ray.z - sy * ray.x);
  if (ray.z < 0.0) {
    gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
    return;
  }
  float across = atan(ray.x, ray.z) / PI + 0.5;
  float up = asin(clamp(ray.y, -1.0, 1.0)) / PI + 0.5;
  float x = clamp(across * 0.5, edge, 0.5 - edge);
  gl_FragColor = vec4(texture2D(frame, vec2(x, up)).rgb, 1.0);
}`

const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value))

/** The view turned by some degrees, kept where there is a picture. */
export const turnView = ({ yaw, pitch }, right, up) => ({
  yaw: clamp(yaw + right, MAX_YAW),
  pitch: clamp(pitch + up, MAX_PITCH),
})

/** @returns {((video: HTMLVideoElement, view: Object) => void)|null} */
function createPainter(canvas) {
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX_SHADER],
    [gl.FRAGMENT_SHADER, FRAGMENT_SHADER],
  ]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    log('flat-view', 'error', gl.getProgramInfoLog(program) || 'no program')
    return null
  }
  gl.useProgram(program)

  // One triangle that covers the whole canvas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW,
  )
  const corner = gl.getAttribLocation(program, 'corner')
  gl.enableVertexAttribArray(corner)
  gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)

  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
  for (const [name, value] of [
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
    [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
  ])
    gl.texParameteri(gl.TEXTURE_2D, name, value)
  const [extent, turn, edge] = ['extent', 'turn', 'edge'].map((name) =>
    gl.getUniformLocation(program, name),
  )
  const radians = Math.PI / 180

  return (video, { yaw, pitch }) => {
    const scale = window.devicePixelRatio || 1
    const width = Math.round(canvas.clientWidth * scale)
    const height = Math.round(canvas.clientHeight * scale)
    if (canvas.width !== width) canvas.width = width
    if (canvas.height !== height) canvas.height = height
    gl.viewport(0, 0, width, height)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, video)
    const half = Math.tan((FIELD_OF_VIEW / 2) * radians)
    gl.uniform2f(extent, half, (half * height) / width)
    gl.uniform2f(turn, yaw * radians, pitch * radians)
    gl.uniform1f(edge, 0.5 / video.videoWidth)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}

/** The canvas itself; its WebGL context lives as long as it is mounted. */
function FlatCanvas({ videoRef, viewRef, onUnavailable }) {
  const canvasRef = useRef(null)
  const staleRef = useRef(true)
  const dragRef = useRef(null)

  useEffect(() => {
    const canvas = canvasRef.current
    const paint = createPainter(canvas)
    if (!paint) {
      onUnavailable()
      return
    }
    const video = videoRef.current
    const refresh = () => (staleRef.current = true)
    const events = ['loadeddata', 'seeked', 'pause', 'ended']
    events.forEach((name) => video.addEventListener(name, refresh))
    const resized = new ResizeObserver(refresh)
    resized.observe(canvas)
    refresh()
    let frame = requestAnimationFrame(function loop() {
      frame = requestAnimationFrame(loop)
      if (video.paused && !staleRef.current) return
      if (video.readyState < video.HAVE_CURRENT_DATA || !canvas.clientWidth)
        return
      staleRef.current = false
      paint(video, viewRef.current)
    })
    return () => {
      cancelAnimationFrame(frame)
      resized.disconnect()
      events.forEach((name) => video.removeEventListener(name, refresh))
      // Browsers allow few live contexts; do not wait for garbage collection.
      canvas
        .getContext('webgl')
        ?.getExtension('WEBGL_lose_context')
        ?.loseContext()
    }
  }, [])

  const show = (view) => {
    viewRef.current = view
    staleRef.current = true
  }
  const drag = (e) => {
    const from = dragRef.current
    if (!from) return
    dragRef.current = { x: e.clientX, y: e.clientY }
    // The picture follows the pointer, so the view turns the other way.
    const degrees = FIELD_OF_VIEW / canvasRef.current.clientWidth
    show(
      turnView(
        viewRef.current,
        (from.x - e.clientX) * degrees,
        (e.clientY - from.y) * degrees,
      ),
    )
  }
  const stopDrag = () => (dragRef.current = null)

  return html`
    <canvas
      ref=${canvasRef}
      tabindex="0"
      role="img"
      aria-label="Flat view of the clip. Drag or use the arrow keys to look around."
      title="Drag to look around, double-click to face ahead"
      style=${{ ...FILL, cursor: 'grab', touchAction: 'none' }}
      onPointerDown=${(e) => {
        dragRef.current = { x: e.clientX, y: e.clientY }
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove=${drag}
      onPointerUp=${stopDrag}
      onPointerCancel=${stopDrag}
      onDblClick=${() => show(AHEAD)}
      onKeyDown=${(e) => {
        const turn = KEYS[e.key]
        if (!turn) return
        e.preventDefault()
        show(turnView(viewRef.current, ...turn))
      }}
    />
  `
}

/**
 * @param {Object} props
 * @param {{ current: HTMLVideoElement }} props.videoRef - a side-by-side VR180
 *   video in the same positioned parent
 * @param {() => void} props.onUnavailable - the browser cannot draw it
 */
export function FlatView({ videoRef, onUnavailable }) {
  const boxRef = useRef(null)
  const viewRef = useRef(AHEAD)
  const [onScreen, setOnScreen] = useState(false)

  useEffect(() => {
    const observer = new IntersectionObserver((entries) =>
      setOnScreen(entries.at(-1).isIntersecting),
    )
    observer.observe(boxRef.current)
    return () => observer.disconnect()
  }, [])

  return html`
    <div ref=${boxRef} style=${FILL}>
      ${
        onScreen &&
        html`<${FlatCanvas}
          videoRef=${videoRef}
          viewRef=${viewRef}
          onUnavailable=${onUnavailable}
        />`
      }
    </div>
  `
}
