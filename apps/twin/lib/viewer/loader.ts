const VIEWER_URL = "https://developer.api.autodesk.com/modelderivative/v2/viewers/7.*"

let runtime: Promise<void> | null = null

/** Injects the Viewer 7 script once and runs its Initializer once, for SVF2. */
export function loadViewerRuntime(): Promise<void> {
  runtime ??= injectViewer().then(
    () =>
      new Promise<void>((resolve) =>
        Autodesk.Viewing.Initializer({ env: "AutodeskProduction2", api: "streamingV2", getAccessToken }, () => resolve())
      )
  )
  runtime.catch(() => {
    runtime = null
  })
  return runtime
}

function injectViewer(): Promise<void> {
  return new Promise((resolve, reject) => {
    const style = document.createElement("link")
    style.rel = "stylesheet"
    style.href = `${VIEWER_URL}/style.min.css`
    const script = document.createElement("script")
    script.src = `${VIEWER_URL}/viewer3D.min.js`
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      style.remove()
      reject(new Error("The viewer script failed to load."))
    }
    document.head.append(style, script)
  })
}

/** The token comes from this app's own server for this session; it is never logged. */
function getAccessToken(done: (accessToken: string, expiresInSeconds: number) => void) {
  fetch("/api/viewer-token", { credentials: "include", cache: "no-store" })
    .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`status ${response.status}`))))
    .then(({ accessToken, expiresInSeconds }: { accessToken: string; expiresInSeconds: number }) => done(accessToken, expiresInSeconds))
    .catch((error: Error) => console.error(`The viewer token request failed: ${error.message}`))
}

export function loadModel(viewer: Autodesk.Viewing.Viewer3D, urn: string): Promise<Autodesk.Viewing.Model> {
  return new Promise((resolve, reject) =>
    Autodesk.Viewing.Document.load(
      `urn:${urn}`,
      (doc) => viewer.loadDocumentNode(doc, doc.getRoot().getDefaultGeometry()).then(resolve, reject),
      (code, message) => reject(new Error(`The model failed to load (${code}): ${message}`))
    )
  )
}
