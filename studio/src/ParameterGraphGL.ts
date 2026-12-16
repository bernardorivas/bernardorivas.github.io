// The base graph is fixed in layout coordinates. A pan or zoom updates
// uniforms only. The foreground canvas handles selection, text and input.
const vertex = `
  attribute vec2 position;
  attribute vec3 color;
  uniform vec4 transform;
  uniform mediump vec3 marker;
  varying mediump vec3 tint;
  void main() {
    gl_Position = vec4(position * transform.xy + transform.zw, 0., 1.);
    gl_PointSize = marker.z;
    tint = color;
  }`
const fragment = `
  precision mediump float;
  uniform mediump vec3 marker;
  uniform float lineAlpha;
  varying mediump vec3 tint;
  void main() {
    if (marker.x == 0.) {
      gl_FragColor = vec4(.282, .424, .549, lineAlpha);
    } else {
      float d = length(gl_PointCoord - .5) * marker.z;
      float alpha = 1. - smoothstep(marker.y - .5, marker.y + .5, d);
      float border = marker.y > marker.x ? smoothstep(marker.x - .5, marker.x + .5, d) : 0.;
      gl_FragColor = vec4(mix(tint, vec3(1.), border), alpha);
    }
  }`

type Vertex = { x: number; y: number; near: Set<number> }
type View = { w: number; h: number; sx: number; sy: number; tx: number; ty: number; radius: number }

export function createGraphLayer<T extends Vertex>(
  canvas: HTMLCanvasElement,
  vertices: T[],
  color: (v: T) => string,
) {
  const gl = canvas.getContext('webgl', { alpha: false, depth: false, antialias: true })
  if (!gl || gl.isContextLost()) return null
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type)
    if (!shader) {
      gl.deleteProgram(program)
      return null
    }
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)

  // Each undirected edge appears twice in the adjacency sets. Emit it once.
  const data = new Float32Array(vertices.length * 5)
  const indices = new Uint16Array(vertices.reduce((sum, v) => sum + v.near.size, 0))
  let k = 0
  vertices.forEach((v, i) => {
    const rgb = parseInt(color(v).slice(1), 16)
    data.set([v.x, v.y, (rgb >> 16) / 255, ((rgb >> 8) & 255) / 255, (rgb & 255) / 255], 5 * i)
    for (const j of v.near)
      if (i < j) {
        indices[k++] = i
        indices[k++] = j
      }
  })
  const points = gl.createBuffer(),
    edges = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, points)
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, edges)
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW)
  const position = gl.getAttribLocation(program, 'position')
  const tint = gl.getAttribLocation(program, 'color')
  gl.enableVertexAttribArray(position)
  gl.enableVertexAttribArray(tint)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 20, 0)
  gl.vertexAttribPointer(tint, 3, gl.FLOAT, false, 20, 8)
  const transform = gl.getUniformLocation(program, 'transform')
  const marker = gl.getUniformLocation(program, 'marker')
  const lineAlpha = gl.getUniformLocation(program, 'lineAlpha')
  gl.enable(gl.BLEND)
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA)
  gl.clearColor(1, 1, 1, 1)
  const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1]
  const dispose = () => {
    gl.deleteBuffer(points)
    gl.deleteBuffer(edges)
    gl.deleteProgram(program)
  }
  if (gl.getError() !== gl.NO_ERROR) {
    dispose()
    return null
  }
  return {
    dispose,
    draw({ w, h, sx, sy, tx, ty, radius }: View) {
      const dpr = window.devicePixelRatio || 1
      const inner = radius * dpr,
        outer = inner + (radius > 3 ? 1.3 * dpr : 0)
      const diameter = 2 * outer + 1
      if (diameter > maxPoint || gl.isContextLost()) return false
      if (canvas.width !== Math.round(w * dpr)) canvas.width = Math.round(w * dpr)
      if (canvas.height !== Math.round(h * dpr)) canvas.height = Math.round(h * dpr)
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform4f(transform, (2 * sx) / w, (-2 * sy) / h, (2 * tx) / w - 1, 1 - (2 * ty) / h)
      gl.uniform1f(lineAlpha, Math.min(0.35, 0.12 * dpr))
      gl.uniform3f(marker, 0, 0, 1)
      gl.drawElements(gl.LINES, k, gl.UNSIGNED_SHORT, 0)
      gl.uniform3f(marker, inner, outer, diameter)
      gl.drawArrays(gl.POINTS, 0, vertices.length)
      return true
    },
  }
}
