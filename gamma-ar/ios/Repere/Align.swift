import simd

/// Même calcul que src/align.js. Y en haut, sol XZ, échelle 1.
enum Align {
    static let minSpan: Float = 0.2

    struct Fit {
        let yaw: Float
        let modelDistance: Float
        let worldDistance: Float
        var delta: Float { worldDistance - modelDistance }
    }

    static func horizontalDistance(_ a: SIMD3<Float>, _ b: SIMD3<Float>) -> Float {
        hypot(b.x - a.x, b.z - a.z)
    }

    static func normalize(_ angle: Float) -> Float {
        var a = angle
        while a > .pi { a -= 2 * .pi }
        while a < -.pi { a += 2 * .pi }
        return a
    }

    /// nil si les coins sont à moins de 20 cm.
    static func yaw(modelA: SIMD3<Float>, modelB: SIMD3<Float>, worldA: SIMD3<Float>, worldB: SIMD3<Float>) -> Fit? {
        let md = horizontalDistance(modelA, modelB)
        let wd = horizontalDistance(worldA, worldB)
        guard md >= minSpan, wd >= minSpan else { return nil }
        let yaw = normalize(atan2(worldB.x - worldA.x, worldB.z - worldA.z) - atan2(modelB.x - modelA.x, modelB.z - modelA.z))
        return Fit(yaw: yaw, modelDistance: md, worldDistance: wd)
    }

    /// Rotation Y puis translation : modelA tombe sur worldA. Pas de mise à l'échelle.
    static func transform(pivotLocal: SIMD3<Float>, pivotWorld: SIMD3<Float>, yaw: Float) -> simd_float4x4 {
        let rotation = simd_quatf(angle: yaw, axis: [0, 1, 0])
        let rotated = rotation.act(pivotLocal)
        var matrix = simd_float4x4(rotation)
        matrix.columns.3 = SIMD4<Float>(pivotWorld - rotated, 1)
        return matrix
    }
}
