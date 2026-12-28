// Generates only macOS Dock/legacy Finder icon renditions.
// The full-bleed iOS master and extension/website icons stay unchanged.
// Run from the repository root: swift scripts/build-mac-icons.swift
import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

let root = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let icons = root.appendingPathComponent("safari/Dark Light/Dark Light/Assets.xcassets/AppIcon.appiconset")
let sourceURL = icons.appendingPathComponent("mac-icon-512@2x.png")
guard let source = CGImageSourceCreateWithURL(sourceURL as CFURL, nil),
      let artwork = CGImageSourceCreateImageAtIndex(source, 0, nil),
      artwork.width == 1024, artwork.height == 1024 else {
    fatalError("Expected the unmasked 1024×1024 iOS master icon")
}
let colorSpace = CGColorSpace(name: CGColorSpace.sRGB)!
func canvas(_ size: Int) -> CGContext {
    CGContext(data: nil, width: size, height: size, bitsPerComponent: 8,
              bytesPerRow: size * 4, space: colorSpace,
              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
}
let master = canvas(1024)
let body = CGRect(x: 64, y: 64, width: 896, height: 896)
master.interpolationQuality = .high
master.setAllowsAntialiasing(true)
master.setShouldAntialias(true)
master.addPath(CGPath(roundedRect: body, cornerWidth: 200, cornerHeight: 200, transform: nil))
master.clip()
master.draw(artwork, in: body)
let macMaster = master.makeImage()!
for (points, scale) in [(16,1),(16,2),(32,1),(32,2),(128,1),(128,2),(256,1),(256,2),(512,1),(512,2)] {
    let n = points * scale
    let image: CGImage
    if n == 1024 { image = macMaster } else {
        let ctx = canvas(n)
        ctx.interpolationQuality = .high
        ctx.draw(macMaster, in: CGRect(x: 0, y: 0, width: n, height: n))
        image = ctx.makeImage()!
    }
    let name = n == 1024 ? "mac-icon-512@2x-mac.png" : "mac-icon-\(points)@\(scale)x.png"
    let output = icons.appendingPathComponent(name)
    guard let dest = CGImageDestinationCreateWithURL(output as CFURL, UTType.png.identifier as CFString, 1, nil) else {
        fatalError("Cannot write \(name)")
    }
    CGImageDestinationAddImage(dest, image, nil)
    guard CGImageDestinationFinalize(dest) else { fatalError("Cannot finalize \(name)") }
}
