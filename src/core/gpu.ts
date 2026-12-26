export interface WebGLCapabilityReport {
  supported: boolean;
  isSoftwareGl: boolean;
  rendererName: string;
}

/**
 * Probes WebGL2/WebGL support and detects software rasterizers (SwiftShader,
 * llvmpipe, softpipe, WARP) from the GPU renderer string rather than user agent.
 * Immediately frees the probe context so mobile browsers do not exhaust context limits.
 */
export function probeWebGLCapabilities(): WebGLCapabilityReport {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      probeCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) ||
      probeCanvas.getContext('webgl', { powerPreference: 'high-performance' });

    if (!gl) {
      return {
        supported: false,
        isSoftwareGl: true,
        rendererName: 'Unavailable',
      };
    }

    const debugExt = gl.getExtension('WEBGL_debug_renderer_info');
    const param = debugExt ? debugExt.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const rendererName = String(gl.getParameter(param) || 'Unknown GPU');
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(rendererName);

    gl.getExtension('WEBGL_lose_context')?.loseContext();

    return {
      supported: true,
      isSoftwareGl,
      rendererName,
    };
  } catch {
    return {
      supported: false,
      isSoftwareGl: true,
      rendererName: 'Probe failed',
    };
  }
}
