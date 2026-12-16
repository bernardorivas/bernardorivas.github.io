import type { Face } from './cubeSceneGeometry'

// Faces are ordered and projected once for both renderers and hit testing.
export function webgl(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl', { antialias: true, depth: false })
  if (!gl || gl.isContextLost()) return null
  const program = gl.createProgram()
  if (!program) return null
  for (const [type, source] of [
    [gl.VERTEX_SHADER, `
      attribute vec2 position;
      attribute vec4 color;
      varying mediump vec4 tint;
      void main() {
        gl_Position = vec4(position, 0., 1.);
        tint = color;
      }`],
    [gl.FRAGMENT_SHADER, `
      precision mediump float;
      varying mediump vec4 tint;
      void main() {
        gl_FragColor = tint;
      }`],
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
  const buffer = gl.createBuffer()
  if (!buffer || !gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteBuffer(buffer)
    gl.deleteProgram(program)
    return null
  }
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
  const position = gl.getAttribLocation(program, 'position'), color = gl.getAttribLocation(program, 'color')
  gl.enableVertexAttribArray(position)
  gl.enableVertexAttribArray(color)
  gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 24, 0)
  gl.vertexAttribPointer(color, 4, gl.FLOAT, false, 24, 8)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
  const triangles = [0, 1, 2, 0, 2, 3]
  let data = new Float32Array()
  return {
    draw(faces: Face[], width: number, height: number) {
      const ratio = Math.min(2, window.devicePixelRatio || 1)
      const w = Math.round(width * ratio), h = Math.round(height * ratio)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
      }
      gl.viewport(0, 0, w, h)
      gl.clear(gl.COLOR_BUFFER_BIT)
      if (!faces.length) return
      if (data.length < faces.length * 36) data = new Float32Array(faces.length * 36)
      let i = 0
      for (const { corners, rgb, opacity } of faces) {
        for (const index of triangles) {
          const point = corners[index]
          data[i++] = 2 * point.x / width - 1
          data[i++] = 1 - 2 * point.y / height
          data[i++] = rgb[0] / 255
          data[i++] = rgb[1] / 255
          data[i++] = rgb[2] / 255
          data[i++] = opacity
        }
      }
      gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, i), gl.DYNAMIC_DRAW)
      gl.drawArrays(gl.TRIANGLES, 0, i / 6)
    },
    dispose() {
      gl.deleteBuffer(buffer)
      gl.deleteProgram(program)
    },
  }
}
