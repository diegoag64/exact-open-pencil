// Draw each emoji as macOS does, 1 em wide from 0.07 em below its baseline, on white.
import AppKit

struct Emoji: Decodable { let text: String, x: CGFloat, y: CGFloat, size: Int }

let emoji = try JSONDecoder().decode([Emoji].self, from: FileHandle.standardInput.readDataToEndOfFile())
let pictures: [[UInt8]] = emoji.map { item in
    // Shrink a large picture, as Core does.
    let room = item.size + 1, em = CGFloat(item.size), scale: CGFloat = 160 / em
    func context(_ side: Int) -> CGContext {
        CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                  space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    }
    let large = context(160)
    let font = CTFontCreateWithName("Apple Color Emoji" as CFString, em * scale, nil)
    large.textPosition = CGPoint(x: 0, y: 160 * (1 - 0.8775))
    CTLineDraw(CTLineCreateWithAttributedString(NSAttributedString(string: item.text, attributes: [.font: font])), large)
    let small = context(room)
    small.setFillColor(CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1))
    small.fill(CGRect(x: 0, y: 0, width: room, height: room))
    small.interpolationQuality = .high
    small.draw(large.makeImage()!, in: CGRect(x: item.x, y: CGFloat(room) - item.y - em, width: em, height: em))
    return Array(UnsafeRawBufferPointer(start: small.data!, count: room * room * 4))
}
FileHandle.standardOutput.write(try JSONEncoder().encode(pictures))
