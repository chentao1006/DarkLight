import AppKit

let assets = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
let headerArt = NSImage(contentsOf: assets.appendingPathComponent("app-store-product-page-header-art.png"))!
let searchArt = NSImage(contentsOf: assets.appendingPathComponent("app-store-search-results-art.png"))!

func render(_ art: NSImage, width: Int, height: Int, title: String, tagline: String, output: String, titleSize: CGFloat, taglineSize: CGFloat, point: NSPoint, taglineX: CGFloat? = nil, taglineY: CGFloat? = nil, textColor: NSColor = .white, taglineColor: NSColor? = nil) {
    let bitmap = NSBitmapImageRep(
        bitmapDataPlanes: nil, pixelsWide: width, pixelsHigh: height,
        bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
        colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
    )!
    let context = NSGraphicsContext(bitmapImageRep: bitmap)!
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = context
    art.draw(in: NSRect(x: 0, y: 0, width: width, height: height), from: NSRect(origin: .zero, size: art.size), operation: .sourceOver, fraction: 1)
    let shadow = NSShadow()
    shadow.shadowColor = NSColor.black.withAlphaComponent(0.72)
    shadow.shadowOffset = NSSize(width: 0, height: -5)
    shadow.shadowBlurRadius = 12
    let titleLines = title.split(separator: "\n", omittingEmptySubsequences: false)
    for (index, line) in titleLines.enumerated() {
        String(line).draw(at: NSPoint(x: point.x, y: point.y - CGFloat(index) * titleSize * 1.02), withAttributes: [
            .font: NSFont.systemFont(ofSize: titleSize, weight: .bold),
            .foregroundColor: textColor, .shadow: shadow
        ])
    }
    let subtitleY = taglineY ?? point.y - CGFloat(titleLines.count) * titleSize * 1.02 - taglineSize - 28
    for (index, line) in tagline.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
        String(line).draw(at: NSPoint(x: taglineX ?? point.x, y: subtitleY - CGFloat(index) * taglineSize * 1.05), withAttributes: [
            .font: NSFont.systemFont(ofSize: taglineSize, weight: .medium),
            .foregroundColor: taglineColor ?? textColor, .shadow: shadow
        ])
    }
    NSGraphicsContext.restoreGraphicsState()
    try! bitmap.representation(using: .jpeg, properties: [.compressionFactor: 0.98])!.write(to: assets.appendingPathComponent(output))
}

// Header copy remains inside Apple's 1646 × 661 art-safe area.
let darkInk = NSColor(red: 0.04, green: 0.08, blue: 0.15, alpha: 1)
render(headerArt, width: 3840, height: 1646, title: "Dark Light", tagline: "Appearance,\nYour Way", output: "app-store-product-page-header-en.jpg", titleSize: 250, taglineSize: 108, point: NSPoint(x: 1160, y: 800), taglineX: 1830, taglineY: 650, taglineColor: darkInk)
render(headerArt, width: 3840, height: 1646, title: "暗光", tagline: "黑暗或光明，\n你的抉择", output: "app-store-product-page-header-zh-Hans.jpg", titleSize: 310, taglineSize: 118, point: NSPoint(x: 1160, y: 800), taglineX: 1870, taglineY: 650, taglineColor: darkInk)

render(searchArt, width: 1920, height: 1280, title: "Dark Light", tagline: "Appearance, Your Way", output: "app-store-search-results-en.jpg", titleSize: 144, taglineSize: 78, point: NSPoint(x: 128, y: 920))
render(searchArt, width: 1920, height: 1280, title: "暗光", tagline: "黑暗或光明，你的抉择", output: "app-store-search-results-zh-Hans.jpg", titleSize: 156, taglineSize: 88, point: NSPoint(x: 128, y: 920))
