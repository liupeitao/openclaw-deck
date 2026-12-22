import * as T from 'three'

// Only scenery flares share the texture and additive blend mode. Keep their
// transforms in the existing rigs for the spinning deck, doors, trains and cars.
export function batchLights(scene: T.Scene, scenery: T.Group) {
  const lights: T.Sprite[] = []
  scenery.traverse((node) => {
    if (
      node instanceof T.Sprite &&
      node.material.blending === T.AdditiveBlending &&
      node.material.map &&
      (!lights.length || node.material.map === lights[0].material.map)
    ) {
      lights.push(node)
      node.layers.disableAll()
      node.updateMatrix()
      node.matrixAutoUpdate = false
    }
  })
  if (!lights.length) return
  const quads = new T.PlaneGeometry()
  const colors = new T.InstancedBufferAttribute(new Float32Array(4 * lights.length), 4).setUsage(
    T.DynamicDrawUsage,
  )
  quads.setAttribute('color', colors)
  const layer = new T.InstancedMesh(
    quads,
    new T.MeshBasicMaterial({
      map: lights[0].material.map,
      vertexColors: true,
      transparent: true,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
    lights.length,
  )
  layer.instanceMatrix.setUsage(T.DynamicDrawUsage)
  layer.frustumCulled = false
  layer.name = 'City lights'
  scenery.add(layer)
  const vp = new T.Matrix4(),
    frustum = new T.Frustum(),
    center = new T.Vector3(),
    face = new T.Matrix4(),
    scale = new T.Vector3()
  // World matrices are now current, and the renderer hasn't uploaded instances yet.
  scene.onBeforeRender = (_renderer, _scene, camera) => {
    if (!scenery.visible) return
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse))
    let n = 0
    for (const light of lights) {
      if (!light.visible || !frustum.intersectsSprite(light)) continue
      let parent = light.parent
      while (parent && parent !== scenery && parent.visible) parent = parent.parent
      if (parent !== scenery) continue
      const { color, opacity } = light.material
      center.setFromMatrixPosition(light.matrixWorld)
      scale.setFromMatrixScale(light.matrixWorld)
      colors.setXYZW(n, color.r, color.g, color.b, opacity)
      layer.setMatrixAt(n++, face.copy(camera.matrixWorld).scale(scale).setPosition(center))
    }
    layer.count = n
    layer.visible = n > 0
    if (!n) return
    for (const attribute of [colors, layer.instanceMatrix]) {
      attribute.clearUpdateRanges()
      attribute.addUpdateRange(0, n * attribute.itemSize)
      attribute.needsUpdate = true
    }
  }
}
