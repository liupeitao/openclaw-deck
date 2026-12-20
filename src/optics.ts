import * as T from 'three'

// Downsample once into a mip chain. The HUD stays outside of the lens pass.
export function optics(renderer: T.WebGLRenderer) {
  const color = new T.WebGLRenderTarget(1, 1, {
    colorSpace: T.SRGBColorSpace,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
    samples: Math.min(4, renderer.capabilities.maxSamples),
  })
  const pass = new T.Scene()
  const lens = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1)
  const material = new T.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { exposure: { value: color.texture } },
    vertexShader: `varying vec2 coord;
    void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader: `varying vec2 coord;
    uniform sampler2D exposure;
    vec3 shine(float lod){
      vec3 light=textureLod(exposure,coord,lod).rgb;
      float v=dot(light,vec3(.26,.65,.09));
      return light*smoothstep(.04,.31,v);
    }
    void main(){
      vec3 sharp=textureLod(exposure,coord,0.).rgb;
      vec3 bloom=shine(2.6)*.31+shine(4.5)*.24+shine(6.7)*.30;
      vec3 col=sharp+(.9-sharp*.81)*bloom;
      vec2 dist=(coord-.5);
      col*=1.025-.39*dot(dist,dist);
      gl_FragColor=vec4(col,1.);
      #include <colorspace_fragment>
    }`,
  })
  const geometry = new T.PlaneGeometry(2, 2)
  const size = new T.Vector2()
  pass.add(new T.Mesh(geometry, material))
  return {
    draw(scene: T.Scene, camera: T.Camera, quality: number) {
      renderer.getDrawingBufferSize(size)
      if (quality < 1.5 || size.x * size.y > 8500000) {
        if (color.width > 1) color.setSize(1, 1)
        renderer.render(scene, camera)
        return
      }
      color.setSize(size.x, size.y)
      renderer.setRenderTarget(color)
      renderer.render(scene, camera)
      renderer.setRenderTarget(null)
      renderer.render(pass, lens)
    },
    dispose() {
      color.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}
