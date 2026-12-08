import ARKit
import RealityKit
import SwiftUI
import UniformTypeIdentifiers

/// Charge le USDZ exporté par Repère (coordonnées du plan, piquets Piquet_A et Piquet_B),
/// puis demande les deux coins réels au sol. ARKit suit les pas : le plan reste sur les coins.
final class Session: ObservableObject {
    @Published var message = "Ouvrez le USDZ exporté par Repère."
    @Published var readout = ""
    let arView = ARView(frame: .zero)
    private var model: Entity?
    private var anchor: AnchorEntity?
    private var cornerA: SIMD3<Float>?
    private var cornerB: SIMD3<Float>?
    private var worldA: SIMD3<Float>?

    init() {
        let config = ARWorldTrackingConfiguration()
        config.planeDetection = [.horizontal]
        if ARWorldTrackingConfiguration.supportsSceneReconstruction(.mesh) {
            config.sceneReconstruction = .mesh
        }
        arView.session.run(config)
    }

    func load(url: URL) {
        let access = url.startAccessingSecurityScopedResource()
        defer { if access { url.stopAccessingSecurityScopedResource() } }
        guard let entity = try? Entity.load(contentsOf: url) else {
            message = "Fichier illisible. Utilisez le USDZ de Repère."
            return
        }
        let poles = findPoles(in: entity)
        guard let a = poles.a, let b = poles.b else {
            message = "Pas de piquets A et B dans ce fichier. Choisissez les deux coins dans Repère avant l'export."
            return
        }
        cornerA = a
        cornerB = b
        model = entity
        worldA = nil
        message = "Touchez le sol sur le coin réel A."
    }

    /// The USDZ exporter drops node names, so the poles are found by size:
    /// 2 m tall (corner A) and 1.2 m tall (corner B), 4 cm wide. Returns the floor point under each pole.
    private func findPoles(in root: Entity) -> (a: SIMD3<Float>?, b: SIMD3<Float>?) {
        var a: SIMD3<Float>?
        var b: SIMD3<Float>?
        func walk(_ entity: Entity) {
            if entity.components.has(ModelComponent.self) {
                let bounds = entity.visualBounds(relativeTo: nil)
                let size = bounds.extents
                if abs(size.x - 0.04) < 0.01, abs(size.z - 0.04) < 0.01 {
                    let base = SIMD3<Float>(bounds.center.x, bounds.min.y, bounds.center.z)
                    if abs(size.y - 2.0) < 0.05 { a = base }
                    if abs(size.y - 1.2) < 0.05 { b = base }
                }
            }
            for child in entity.children { walk(child) }
        }
        walk(root)
        return (a, b)
    }

    func tap(at point: CGPoint) {
        guard model != nil, let cornerA, let cornerB else { return }
        guard let hit = arView.raycast(from: point, allowing: .estimatedPlane, alignment: .horizontal).first else {
            message = "Pas de sol trouvé ici. Visez le sol et bougez un peu la tablette."
            return
        }
        let c = hit.worldTransform.columns.3
        let world = SIMD3<Float>(c.x, c.y, c.z)
        guard let worldA else {
            self.worldA = world
            message = "Touchez le sol sur le coin réel B."
            return
        }
        guard let fit = Align.yaw(modelA: cornerA, modelB: cornerB, worldA: worldA, worldB: world) else {
            self.worldA = nil
            message = "Coins trop proches. Recommencez par A."
            return
        }
        place(Align.transform(pivotLocal: cornerA, pivotWorld: worldA, yaw: fit.yaw))
        readout = String(format: "Plan %.2f m · chantier %.2f m · écart %+.0f cm", fit.modelDistance, fit.worldDistance, fit.delta * 100)
        message = "Plan calé. Marchez : il reste sur les coins."
        self.worldA = nil
    }

    private func place(_ matrix: simd_float4x4) {
        guard let model else { return }
        anchor?.removeFromParent()
        let next = AnchorEntity(world: matrix)
        model.removeFromParent()
        next.addChild(model)
        arView.scene.addAnchor(next)
        anchor = next
    }
}

struct ARContainer: UIViewRepresentable {
    let session: Session
    func makeUIView(context: Context) -> ARView {
        let tap = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.onTap(_:)))
        session.arView.addGestureRecognizer(tap)
        return session.arView
    }
    func updateUIView(_ uiView: ARView, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(session: session) }

    final class Coordinator: NSObject {
        let session: Session
        init(session: Session) { self.session = session }
        @objc func onTap(_ gesture: UITapGestureRecognizer) {
            session.tap(at: gesture.location(in: session.arView))
        }
    }
}

struct ContentView: View {
    @StateObject private var session = Session()
    @State private var picking = false

    var body: some View {
        ZStack(alignment: .bottom) {
            ARContainer(session: session).ignoresSafeArea()
            VStack(spacing: 10) {
                Text(session.message).font(.headline)
                if !session.readout.isEmpty { Text(session.readout).font(.system(.body, design: .monospaced)) }
                Button("Ouvrir un USDZ") { picking = true }
                    .frame(minWidth: 200, minHeight: 48)
                    .background(Color(red: 1, green: 0.82, blue: 0.25))
                    .foregroundColor(.black)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            }
            .padding()
            .background(Color(red: 0.06, green: 0.08, blue: 0.09).opacity(0.88))
            .foregroundColor(.white)
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .padding()
        }
        .fileImporter(isPresented: $picking, allowedContentTypes: [.usdz]) { result in
            if case let .success(url) = result { session.load(url: url) }
        }
    }
}
