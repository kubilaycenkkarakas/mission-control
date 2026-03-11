'use client'

export function AgentSpawnPanel() {
  return (
    <div className="p-6 space-y-6">
      <div className="border-b border-border pb-4">
        <h1 className="text-3xl font-bold text-foreground">Agent Spawn Control</h1>
        <p className="text-muted-foreground mt-2">
          Native Mission Control mode does not expose disabled spawn controls.
        </p>
      </div>

      <div className="bg-card border border-border rounded-lg p-6 space-y-4">
        <div className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-4">
          <h2 className="text-lg font-semibold text-foreground">Spawn disabled in OpenClaw-native mode</h2>
          <p className="text-sm text-muted-foreground mt-2">
            Spawn controls are intentionally disabled here. OpenClaw 2026.3.8 still has upstream regressions around native spawned sessions, so this panel stays read-only until upstream spawning stabilizes.
          </p>
        </div>

        <div className="text-sm text-muted-foreground space-y-2">
          <p>Use one of these instead:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li>Message an existing agent from Mission Control.</li>
            <li>Use the OpenClaw Control UI for direct operator actions.</li>
            <li>Wait for upstream native spawn support to stabilize before re-enabling this panel.</li>
          </ul>
        </div>
      </div>
    </div>
  )
}
