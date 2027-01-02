import AppKit
import CoreText
import WebKit
import UniformTypeIdentifiers

func polygonalPath(in box: CGRect, pointCount: Int, innerRadius: CGFloat? = nil) -> CGPath {
  let path = CGMutablePath()
  let count = innerRadius == nil ? pointCount : pointCount * 2
  for index in 0..<count {
    let angle = 2 * CGFloat.pi * CGFloat(index) / CGFloat(count) - .pi / 2
    let radius = index.isMultiple(of: 2) ? 1 : (innerRadius ?? 1)
    let point = CGPoint(x: box.midX + box.width / 2 * radius * cos(angle),
                        y: box.midY + box.height / 2 * radius * sin(angle))
    if index == 0 { path.move(to: point) } else { path.addLine(to: point) }
  }
  path.closeSubpath()
  return path
}

struct CanvasGuide: Decodable {
  let axis: String
  let position: CGFloat
}

extension Array where Element == Layer {
  func parentOf(_ id: String) -> Layer? {
    for row in self {
      if let parent = row.parentOf(id) { return parent }
    }
    return nil
  }

  func ancestors(of id: String) -> Set<String> {
    var ids = Set<String>()
    var current = id
    while let parent = parentOf(current), ids.insert(parent.id).inserted { current = parent.id }
    return ids
  }

  func layer(_ id: String) -> Layer? {
    for row in self {
      if row.id == id { return row }
      if row.opened, let child = row.selectionRows.first(where: { $0.id == id }) { return child }
    }
    return nil
  }
}

struct Layer: Decodable {
  struct Connector: Decodable {
    struct Endpoint: Decodable { let nodeId: String? }
    let start, end: Endpoint?
    let path: String?
  }
  let connector: Connector?
  let blendMode: String?
  let p3Blend: String?
  let guides: [CanvasGuide]?
  let id, name: String
  let parentId, type: String?
  let componentId: String?
  let hidden, unpainted, locked, textBox, editableText: Bool?
  let boxHit: Bool?
  struct LetterPath: Decodable {
    struct Box: Decodable { let x, y, width, height: CGFloat }
    struct Point: Decodable { let x, y: CGFloat }
    let box: Box
    let points: [Point]
    let closed: Bool
    let start: Point
  }
  let letterPath: LetterPath?
  let pathInput: Bool?
  let x, y, width, height: CGFloat
  struct Panel: Decodable { let x, y, dx, dy: CGFloat }
  let panel: Panel?
  struct MoveOrigin: Decodable { let x, y: CGFloat }
  let moveOrigin: MoveOrigin?
  let positionOrigin: MoveOrigin?
  let positionable, nudgable: Bool?
  let axes, sizeAnchor: [CGFloat]?
  let circleStart: CGFloat?
  let savedCircle: [[CGFloat]]?
  // Selected frames in a closed section have no part of their own.
  let parts, contents, coverage, frameCoverage, picked: [Layer]?
  let boundTextContents: Bool?
  let selectionParent: String?
  var opened: Bool { parts != nil || contents != nil || picked != nil }
  var selectionRows: [Layer] {
    guard opened else { return [self] }
    return [self] + ((parts ?? contents ?? []) + (picked ?? [])).flatMap { $0.selectionRows }
  }

  func parentOf(_ child: String) -> Layer? {
    if picked?.contains(where: { $0.id == child }) == true { return self }
    for part in parts ?? contents ?? [] {
      if part.id == child { return self }
      if let parent = part.parentOf(child) { return parent }
    }
    return nil
  }

  let nested, clip, frame, section, emptyFrame, movableFrame, hasPaint, ownsGaps, firstOnTop, childrenInside: Bool?
  let resizable, duplicable: Bool?
  let resizeAspect: CGFloat?
  enum FrameNesting: String, Decodable { case contained, clipped }
  let nestInto, acceptsFrame: FrameNesting?

  struct Outline: Decodable {
    let type: String?
    let pointCount: Int?
    let starInnerRadius: CGFloat?
    struct EllipseStep: Decodable {
      let rx, ry, start, sweep: CGFloat?
    }
    let ellipseContours: [[EllipseStep]]?
    let cornerRadius: CGFloat
    let smoothPath: [[CGFloat]]?
    let topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius: CGFloat
    let independentCorners, flipX, flipY: Bool
    struct Paint: Decodable {}
    struct Stroke: Decodable {
      let weight: CGFloat?
      let align: String?
    }
    let fills: [Paint]
    let strokes: [Stroke]
    let strokeWeight: CGFloat?
    let independentStrokeWeights: Bool?
    let borderTopWeight, borderRightWeight, borderBottomWeight, borderLeftWeight: CGFloat?
  }
  let outline, hoverOutline: Outline?

  // OpenPencil paints smoothed corners but hit-tests circular ones.
  var hoverPath: CGPath? {
    if outline?.type == "LINE" {
      let path = CGMutablePath()
      path.move(to: .zero)
      path.addLine(to: CGPoint(x: width, y: 0))
      return path
    }
    if outline?.type == "ELLIPSE", circleStart == nil, savedCircle == nil {
      if let contours = outline?.ellipseContours {
        let path = CGMutablePath()
        let center = CGPoint(x: width / 2, y: height / 2)
        for contour in contours {
          var startsContour = true
          for step in contour {
            guard let rx = step.rx, let ry = step.ry, let start = step.start, let sweep = step.sweep else {
              path.addLine(to: center)
              continue
            }
            if startsContour {
              path.move(to: CGPoint(x: center.x + rx * cos(start), y: center.y + ry * sin(start)))
              startsContour = false
            }
            path.addRelativeArc(center: .zero, radius: 1, startAngle: start, delta: sweep,
                                transform: CGAffineTransform(a: rx, b: 0, c: 0, d: ry, tx: center.x, ty: center.y))
          }
          path.closeSubpath()
        }
        return path
      }
      return CGPath(ellipseIn: localBox, transform: nil)
    }
    if let outline, let count = outline.pointCount, outline.type == "POLYGON" || outline.type == "STAR" {
      return polygonalPath(in: localBox, pointCount: count, innerRadius: outline.starInnerRadius)
    }
    guard let o = hoverOutline ?? outline, let steps = o.smoothPath else { return roundedPath }
    let path = CGMutablePath()
    for step in steps {
      switch step.count {
      case 2:
        let end = CGPoint(x: step[0], y: step[1])
        if path.isEmpty { path.move(to: end) } else { path.addLine(to: end) }
      case 3:
        // traceSmoothRect emits the short clockwise arc in y-down coordinates.
        let a = path.currentPoint, b = CGPoint(x: step[1], y: step[2])
        let dx = b.x - a.x, dy = b.y - a.y
        let length = hypot(dx, dy), radius = step[0]
        guard length > 1e-8 else { path.addLine(to: b); continue }
        let offset = sqrt(max(0, radius * radius - length * length / 4)) / length
        let center = CGPoint(x: (a.x + b.x) / 2 - dy * offset, y: (a.y + b.y) / 2 + dx * offset)
        path.addArc(center: center, radius: radius,
                    startAngle: atan2(a.y - center.y, a.x - center.x),
                    endAngle: atan2(b.y - center.y, b.x - center.x), clockwise: false)
      case 6:
        path.addCurve(to: CGPoint(x: step[4], y: step[5]),
                      control1: CGPoint(x: step[0], y: step[1]), control2: CGPoint(x: step[2], y: step[3]))
      default: return roundedPath
      }
    }
    path.closeSubpath()
    if axes != nil || (!o.flipX && !o.flipY) { return path }
    var flip = CGAffineTransform(a: o.flipX ? -1 : 1, b: 0, c: 0, d: o.flipY ? -1 : 1,
                                 tx: o.flipX ? width : 0, ty: o.flipY ? height : 0)
    return path.copy(using: &flip)
  }

  // Fit each corner to its two adjacent edges, as in scene-graph/corners.ts.
  private var fittedRadii: [CGFloat]? {
    guard let o = hoverOutline ?? outline else { return nil }
    var r = o.independentCorners
      ? [o.topLeftRadius, o.topRightRadius, o.bottomRightRadius, o.bottomLeftRadius]
      : Array(repeating: o.cornerRadius, count: 4)
    r = r.map { max(0, $0) }
    guard r.contains(where: { $0 > 0 }) else { return nil }
    let edges = [width, height, width, height]
    let fit = (0..<4).map { i -> CGFloat in
      let sum = r[i] + r[(i + 1) % 4]
      return sum > edges[i] ? edges[i] / sum : 1
    }
    for i in 0..<4 { r[i] *= min(fit[i], fit[(i + 3) % 4]) }
    if axes == nil {
      if o.flipX { r.swapAt(0, 1); r.swapAt(3, 2) }
      if o.flipY { r.swapAt(0, 3); r.swapAt(1, 2) }
    }
    return r
  }

  var roundedPath: CGPath? {
    guard let r = fittedRadii else { return nil }
    let path = CGMutablePath()
    let corners = [CGPoint.zero, CGPoint(x: width, y: 0), CGPoint(x: width, y: height), CGPoint(x: 0, y: height)]
    path.move(to: CGPoint(x: r[0], y: 0))
    for i in [1, 2, 3, 0] {
      if r[i] == 0 { path.addLine(to: corners[i]) }
      else { path.addArc(tangent1End: corners[i], tangent2End: corners[(i + 1) % 4], radius: r[i]) }
    }
    path.closeSubpath()
    return path
  }

  private func containsPoint(_ point: CGPoint) -> Bool {
    let local = point.applying(transform(at: box.origin).inverted())
    return local.x >= 0 && local.x <= width && local.y >= 0 && local.y <= height
  }

  // A plain press on painted padding has no selectable layer, but it
  // stops the hit search and starts a marquee inside that container.
  func marqueeScope(at point: CGPoint, scale: CGFloat) -> Layer? {
    guard let parts = parts ?? contents, hidden != true, locked != true else { return nil }
    let inside = containsPoint(point)
    if section == true, inside || clip != true,
       let inner = parts.last(where: {
         $0.contents != nil && $0.hasPaint == true && $0.hit(at: point, scale: scale) != nil
       }) { return inner }
    return inside && hasPaint == true ? self : nil
  }

  // A plain press stops at a closed frame. Double-click opens one
  // more level, while Command follows the entire painted path.
  func sectionHit(at point: CGPoint, scale: CGFloat, secondary: Bool, guide: Bool,
                  deep: Bool, drill: Bool, selected: [String]) -> Layer? {
    guard hidden != true, secondary || locked != true else { return nil }
    let candidate = hit(at: point, scale: scale, secondary: secondary, guide: guide)
    guard frame == true else { return candidate }
    if candidate == nil && clip == true { return nil }
    if let contents {
      let open = (secondary && selected.contains(id)) ||
        contents.contains { part in part.selectionRows.contains { selected.contains($0.id) } }
      for i in contents.indices {
        let child = contents[firstOnTop == true ? i : contents.count - 1 - i]
        if let target = child.sectionHit(at: point, scale: scale, secondary: secondary,
                                         guide: guide, deep: deep, drill: drill && open, selected: selected) {
          return locked != true && (open || drill || deep) ? target : self
        }
      }
      if candidate != nil && hasPaint == true && locked != true && (open || drill) && !deep,
         let gap = contents.last(where: {
           $0.frame == true && $0.hit(at: point, scale: scale, secondary: secondary) != nil
         }) { return gap }
    }
    return hasPaint == true ? candidate : nil
  }

  func hit(at point: CGPoint, scale: CGFloat, secondary: Bool = false, guide: Bool = false,
           deep: Bool = false, drill: Bool = false, selected: [String] = [], connectorTarget: Bool = false) -> Layer? {
    guard hidden != true, secondary || locked != true, unpainted != true else { return nil }
    // Connector endpoints also search deeply, but can attach to empty bodies.
    let deepSelection = deep && !connectorTarget
    if type == "GROUP", let coverage {
      return coverage.contains { $0.hit(at: point, scale: scale, secondary: secondary, guide: guide) != nil } ? self : nil
    }
    if type == "INSTANCE", deepSelection, !secondary, !guide, let coverage {
      guard clip != true || containsPoint(point) else { return nil }
      return coverage.contains { $0.hit(at: point, scale: scale, deep: true) != nil } ? self : nil
    }
    if let frameCoverage {
      let inside = containsPoint(point)
      guard inside || clip != true else { return nil }
      if inside && hasPaint == true { return self }
      return frameCoverage.contains { $0.hit(at: point, scale: scale, secondary: secondary, guide: guide) != nil } ? self : nil
    }
    if !guide, nested != true, let contents {
      let pad = clip == true ? 0 : 3.5 / scale
      if (clip != true && childrenInside != true) ||
          (point.x >= box.minX - pad && point.x <= box.maxX + pad &&
           point.y >= box.minY - pad && point.y <= box.maxY + pad) {
        for i in contents.indices {
          let child = contents[firstOnTop == true ? i : contents.count - 1 - i]
          if secondary && boundTextContents == true && child.editableText == true { continue }
          if let leaf = child.hit(at: point, scale: scale, secondary: secondary, deep: deepSelection) {
            return locked == true ? self : leaf
          }
        }
      }
      if ownsGaps != true && ((!secondary && !deep) || hasPaint != true) { return nil }
    }
    if let parts {
      guard clip != true || containsPoint(point) else { return nil }
      var empty: Layer?
      for child in parts.reversed() where child.hidden != true {
        let candidate = child.hit(at: point, scale: scale, secondary: secondary, guide: guide, deep: deepSelection)
        if section == true, secondary || child.locked != true, let contents = child.contents {
          if candidate != nil || child.clip != true {
            for i in contents.indices {
              let leaf = contents[child.firstOnTop == true ? i : contents.count - 1 - i]
              if let hit = leaf.sectionHit(at: point, scale: scale, secondary: secondary, guide: guide,
                                           deep: deep, drill: drill, selected: selected) {
                return locked == true ? self : child.locked == true ? child : hit
              }
            }
          }
          if candidate != nil && (child.ownsGaps == true || child.hasPaint == true) {
            if locked == true { return self }
            if !deep && child.locked != true, let target = contents.last(where: {
              $0.frame == true && $0.hit(at: point, scale: scale, secondary: secondary) != nil
            }) { return target }
            if child.ownsGaps == true { return child }
          }
          if candidate != nil && child.hasPaint != false && !secondary && !guide && !deep { return nil }
        }
        guard let hit = candidate else { continue }
        if section == true {
          if hit.ownsGaps == true { return locked == true ? self : hit }
          if hit.hasPaint == false {
            if !deep && hasPaint == true && hit.contents == nil && empty == nil && containsPoint(point) {
              empty = hit
            }
            continue
          }
          return locked == true ? self : hit
        }
        if hit.frame == true && hit.hasPaint == false && (hit.contents ?? hit.coverage)?.contains(where: {
          $0.hit(at: point, scale: scale, secondary: secondary, guide: guide) != nil
        }) != true {
          if !deepSelection && empty == nil { empty = hit }
          continue
        }
        return locked == true ? self : hit
      }
      if let empty { return locked == true ? self : empty }
      if ownsGaps == true && containsPoint(point) { return self }
      guard secondary || guide || deep, hasPaint == true else { return nil }
    }
    let placement = transform(at: box.origin)
    let local = point.applying(placement.inverted())
    if textBox == true || boxHit == true {
      let pad = guide ? 0 : 3.5 / scale
      return local.x >= -pad && local.x <= width + pad &&
        local.y >= -pad && local.y <= height + pad ? self : nil
    }
    if frame == true && outline == nil {
      return local.x >= 0 && local.y >= 0 && local.x <= box.width && local.y <= box.height ? self : nil
    }
    guard let outline, scale > 0
      else { return localBox.contains(local) ? self : nil }
    // Core LAYER_HIT_PAD is in screen points. Keep container clipping
    // exact. Match the web bounds check, then probe in local coordinates.
    let pad = guide ? 0 : 3.5 / scale
    if outline.type == "LINE" {
      return outline.strokes.contains { stroke in
        let weight = stroke.weight ?? outline.strokeWeight ?? 0
        return weight > 0 && hypot(max(0, -local.x, local.x - width),
                                   max(0, local.y, -weight - local.y)) <= pad
      } ? self : nil
    }
    if let savedCircle {
      guard !outline.fills.isEmpty, inBounds(point, pad) else { return nil }
      return savedCircleHit(local, savedCircle, pad) ? self : nil
    }
    if let circleStart {
      return !outline.fills.isEmpty && circleHit(local, start: circleStart, pad: pad) ? self : nil
    }
    if outline.type == "ELLIPSE" || outline.type == "POLYGON" || outline.type == "STAR" {
      guard let path = hoverPath else { return nil }
      let inside = path.contains(local)
      if inside && !outline.fills.isEmpty { return self }
      let reach = outline.strokes.reduce(outline.fills.isEmpty ? 0 : pad) { reach, stroke in
        let weight = stroke.weight ?? outline.strokeWeight ?? 0
        guard weight > 0 else { return reach }
        switch stroke.align {
        case "INSIDE": return inside ? max(reach, weight + pad) : reach
        case "OUTSIDE": return inside ? reach : max(reach, weight + pad)
        default: return max(reach, weight / 2 + pad)
        }
      }
      return reach > 0 && inBounds(point, reach) &&
        path.copy(strokingWithWidth: 2 * reach, lineCap: .round, lineJoin: .round, miterLimit: 1).contains(local) ? self : nil
    }
    if outline.independentStrokeWeights == true && !outline.strokes.isEmpty {
      var weights = [outline.borderTopWeight ?? 0, outline.borderRightWeight ?? 0,
                     outline.borderBottomWeight ?? 0, outline.borderLeftWeight ?? 0]
      if axes == nil {
        if outline.flipX { weights.swapAt(1, 3) }
        if outline.flipY { weights.swapAt(0, 2) }
      }
      let reach = pad + (weights.max() ?? 0)
      guard inBounds(point, reach) else { return nil }
      let distance = edgeDistance(local)
      if !outline.fills.isEmpty && distance <= pad { return self }
      // Core winding excludes the maximum edges. On an unpainted
      // side this determines which adjacent stroke can reach the point.
      // With axes, the inverse transform already removed the flip.
      let insideX = axes == nil && outline.flipX ? local.x > 0 : local.x < width
      let insideY = axes == nil && outline.flipY ? local.y > 0 : local.y < height
      let inside = distance <= 0 && insideX && insideY
      let radii = fittedRadii ?? [0, 0, 0, 0]
      let offsets = [local.y, width - local.x, height - local.y, local.x]
      for i in 0..<4 where weights[i] > 0 {
        let start = offsets[(i + 3) % 4], end = offsets[(i + 1) % 4]
        let a = radii[i], b = radii[(i + 1) % 4]
        let line = hypot(max(0, a - start, b - end), offsets[i])
        let gap = min(line, halfCornerGap(start, offsets[i], a),
                      halfCornerGap(end, offsets[i], b))
        for stroke in outline.strokes {
          let band: CGFloat
          switch stroke.align {
          case "INSIDE": band = inside ? weights[i] : 0
          case "OUTSIDE": band = inside ? 0 : weights[i]
          default: band = weights[i] / 2
          }
          if gap <= band + pad { return self }
        }
      }
      return nil
    }
    var inner: CGFloat = 0, outer: CGFloat = 0
    for stroke in outline.strokes {
      let weight = stroke.weight ?? outline.strokeWeight ?? 0
      guard weight > 0 else { continue }
      switch stroke.align {
      case "INSIDE": inner = max(inner, weight)
      case "OUTSIDE": outer = max(outer, weight)
      default:
        inner = max(inner, weight / 2)
        outer = max(outer, weight / 2)
      }
    }
    guard !outline.fills.isEmpty || inner > 0 || outer > 0 else { return nil }
    let reach = pad + max(inner, outer)
    guard inBounds(point, reach) else { return nil }
    let distance = edgeDistance(local)
    if distance <= 0 && !outline.fills.isEmpty { return self }
    return distance >= -(inner + pad) && distance <= outer + pad ? self : nil
  }

  private func inBounds(_ point: CGPoint, _ reach: CGFloat) -> Bool {
    let bounds = worldBox.insetBy(dx: -reach, dy: -reach)
    return point.x >= bounds.minX && point.x <= bounds.maxX &&
           point.y >= bounds.minY && point.y <= bounds.maxY
  }

  // Each side owns the arc up to the corner bisector (rectangleSides).
  private func halfCornerGap(_ along: CGFloat, _ inward: CGFloat, _ radius: CGFloat) -> CGFloat {
    if along <= radius && inward <= along { return abs(hypot(radius - along, radius - inward) - radius) }
    let tip = radius * (1 - 1 / sqrt(2))
    return hypot(along - tip, inward - tip)
  }

  // Match scene-graph outline/flatten.ts arcPoints for a full turn.
  // Rotate the point into the sector of its nearest chord. Beyond the
  // chord's endpoint, padding is measured to the vertex instead.
  private func circleHit(_ point: CGPoint, start: CGFloat, pad: CGFloat) -> Bool {
    let r = width / 2
    let dx = point.x - r, dy = point.y - r
    let distance = hypot(dx, dy)
    guard distance <= r + pad else { return false }
    let tolerance: CGFloat = pad > 0 ? min(0.25, pad / 4) : 0.25
    let step = r > tolerance ? 2 * acos(1 - tolerance / r) : CGFloat.pi / 2
    let turn = 2 * CGFloat.pi
    // arcPoints subtracts the starting angle after adding a turn.
    // Preserve its rounding before taking the ceiling.
    let sides = ceil(((start + turn) - start) / max(step, 0.001))
    let half = CGFloat.pi / sides
    let angle = (atan2(dy, dx) - start - half).remainder(dividingBy: 2 * half)
    let normal = distance * cos(angle) - r * cos(half)
    let beyond = distance * abs(sin(angle)) - r * sin(half)
    return normal <= 0 || hypot(normal, max(0, beyond)) <= pad
  }

  // The projection admits one closed convex loop of four cubics.
  // Match Core outline/flatten.ts at the current screen-space padding.
  private func savedCircleHit(_ point: CGPoint, _ controls: [[CGFloat]], _ pad: CGFloat) -> Bool {
    guard controls.count == 13, controls.allSatisfy({ $0.count == 2 }) else { return false }
    let tolerance: CGFloat = pad > 0 ? min(0.25, pad / 4) : 0.25
    let points = controls.map { CGPoint(x: $0[0], y: $0[1]) }
    func bend(_ a: CGPoint, _ b: CGPoint, _ c: CGPoint) -> CGFloat {
      hypot(a.x - 2 * b.x + c.x, a.y - 2 * b.y + c.y)
    }
    var positive = false, negative = false
    var previous = points[0]
    for i in stride(from: 0, to: 12, by: 3) {
      let a = points[i], b = points[i+1], c = points[i+2], d = points[i+3]
      let maximum = max(bend(a, b, c), bend(b, c, d))
      let steps = Int(min(65536, max(1, ceil(sqrt(6 * maximum / (8 * tolerance))))))
      for index in 1...steps {
        let t = CGFloat(index) / CGFloat(steps), u = 1 - t
        let w = u * u * u, x = 3 * u * u * t, y = 3 * u * t * t, z = t * t * t
        let next = CGPoint(x: w * a.x + x * b.x + y * c.x + z * d.x,
                           y: w * a.y + x * b.y + y * c.y + z * d.y)
        let dx = next.x - previous.x, dy = next.y - previous.y
        let px = point.x - previous.x, py = point.y - previous.y
        previous = next
        let lengthSquared = dx * dx + dy * dy
        if lengthSquared == 0 { continue }
        let along = min(1, max(0, (px * dx + py * dy) / lengthSquared))
        if hypot(px - along * dx, py - along * dy) <= pad { return true }
        let cross = dx * py - dy * px
        if cross > 0 { positive = true }
        if cross < 0 { negative = true }
      }
    }
    return positive != negative
  }

  // Negative inside. A widened CGPath can leave holes when the padding
  // exceeds the radius or round off a narrow band at very high zoom.
  private func edgeDistance(_ point: CGPoint) -> CGFloat {
    let left = point.x, right = width - left
    let top = point.y, bottom = height - top
    let dx = -min(left, right), dy = -min(top, bottom)
    var distance = dx > 0 && dy > 0 ? hypot(dx, dy) : max(dx, dy)
    guard let radii = fittedRadii else { return distance }
    let x = [left, right, right, left], y = [top, top, bottom, bottom]
    for i in 0..<4 where x[i] < radii[i] && y[i] < radii[i] {
      let r = radii[i]
      distance = max(distance, hypot(r - x[i], r - y[i]) - r)
    }
    return distance
  }
  var box: CGRect { CGRect(x: x, y: y, width: width, height: height) }
  func transform(at origin: CGPoint, using overrideAxes: [CGFloat]? = nil) -> CGAffineTransform {
    guard let axes = overrideAxes ?? axes, axes.count == 6 else { return CGAffineTransform(translationX: origin.x, y: origin.y) }
    return CGAffineTransform(a: axes[0], b: axes[1], c: axes[2], d: axes[3],
                             tx: origin.x + axes[4], ty: origin.y + axes[5])
  }
  var localBox: CGRect { CGRect(origin: .zero, size: box.size) }
  var worldBox: CGRect { localBox.applying(transform(at: box.origin)) }
}

struct UnderlineMetrics: Decodable {
  let thickness, offset: Double
}

struct NamedFeature: Decodable {
  let tag: String
  let name: String?
  let enabled: Bool
}
struct LabelSelection: Decodable {
  struct CaseStyle: Decodable {
    let listType: String?
    let fontSize: Double
    let sizeBinding: String
    let lineHeight: PanelTextLength?
    let lineHeightBinding: String
    let lineHeightMode: String
    let fontAxes: [PanelFontAxis]
    let fontFamily: String
    let faceName: String
    let faceNames: [String]
    let opticalSizeAuto: Bool
    let letterSpacing: PanelTextLength?
    let letterSpacingBinding: String
    let listSpacing, paragraphSpacing, paragraphIndent: Double?
    let bold, italic: Bool
    let commonFeatures: [String: Bool]
    let numberStyle, numberPosition: String?
    let numberStyles, numberPositions: [String]
    let letterCase, numbers, letterforms, stylisticSets, characterVariants, other: [NamedFeature]
    let textCase, textDecoration, textDecorationStyle: String
    let textDecorationSkipInk: Bool
    let textDecorationThickness, textUnderlineOffset: Double?
    let decorationColor: DecorationColor?
    let automaticUnderline: UnderlineMetrics
    let smallCaps, forcedSmallCaps: Bool
  }
  let caseStyle: CaseStyle?
  let textLink: Snapshot.TextLink?
  struct Caret: Decodable { let x, y0, y1: CGFloat }
  let caret: Caret?
  let offset, anchor: Int
  var start: Int { min(offset, anchor) }
  var end: Int { max(offset, anchor) }
  var selectedString: String? {
    guard start >= 0, end <= text.utf16.count, start < end else { return nil }
    return (text as NSString).substring(with: NSRange(location: start, length: end - start))
  }
  func touchesList(_ paragraphs: [Snapshot.Paragraph]?) -> Bool {
    guard let paragraphs else { return false }
    // A newline at the end of the range belongs to the preceding line.
    let units = text.utf16
    let first = units.prefix(start).count(where: { $0 == 10 })
    let last = units.prefix(max(start, end - 1)).count(where: { $0 == 10 })
    return paragraphs.prefix(last + 1).dropFirst(first).contains { $0.listType != "NONE" }
  }

  struct Highlight: Decodable {
    let x, y, width, height: CGFloat
  }
  let text: String
  let axes: [CGFloat]
  let rects: [Highlight]
  struct Segment: Decodable { let from, to: Layer.LetterPath.Point }
  var pathCaret: Segment? = nil
  var pathQuads: [[Layer.LetterPath.Point]]? = nil
  func allowsReplacement(_ value: String) -> Bool {
    guard pathQuads != nil else { return true }
    let result = (text as NSString).replacingCharacters(in: NSRange(location: start, length: end - start), with: value)
    return !result.contains(where: { $0.isNewline }) && result.contains(where: { !$0.isWhitespace })
  }
}

struct Checklist: Decodable {
  struct Box: Decodable {
    let start: Int
    let x, y, size, pad: CGFloat
  }
  let boxes: [Box]
  let hanging: CGFloat
  let axes: [CGFloat]

  func paragraph(at point: CGPoint, in row: Layer, outside: Bool) -> Int? {
    guard row.hidden != true, row.locked != true, axes.count == 6 else { return nil }
    let transform = CGAffineTransform(a: axes[0], b: axes[1], c: axes[2], d: axes[3],
                                      tx: row.x + axes[4], ty: row.y + axes[5])
    let local = point.applying(transform.inverted())
    if outside && (local.x >= 0 || local.x < -hanging || local.y < 0 || local.y > row.height) { return nil }
    // Core gives actual ink priority over padding from an adjacent line.
    for padded in [false, true] {
      for box in boxes {
        let room = padded ? box.pad : 0
        if local.x >= box.x - room && local.x <= box.x + box.size + room &&
           local.y >= box.y - room && local.y <= box.y + box.size + room { return box.start }
      }
    }
    return nil
  }
}

struct LabelDraft: Decodable {
  struct Box: Decodable {
    let width, height: CGFloat
    let axes, sizeAnchor: [CGFloat]?
    var size: CGSize { CGSize(width: width, height: height) }
  }
  let box: Box
  let rasterId: String?
  let caret: LabelSelection.Caret?
  let rects: [LabelSelection.Highlight]
  let pathCaret: LabelSelection.Segment?
  let pathQuads: [[Layer.LetterPath.Point]]?
  let images: [Raster]
}

struct LabelPreview {
  let box: LabelDraft.Box
  var size: CGSize { box.size }
  let id: String
  let rasterId: String
  let selection: LabelSelection
  let image: Raster?
}

struct Raster: Decodable {
  let checks: Checklist?
  let id: String
  let dx, dy: CGFloat
  let data: Data
}

struct NestedMoveDraft: Decodable {
  let images: [Raster]
  let clearedImages: [String]
}

struct PaneLayout: Decodable {
  let id: String?
  let down: Bool?
  let children: [PaneLayout]?
}

struct PaneCamera: Decodable, Equatable {
  let x, y, zoom: CGFloat
}

struct DecorationColor: Decodable, Equatable { let r, g, b, a: CGFloat }

struct PagePaint: Decodable {
  let r, g, b: CGFloat
  // Match the editor's opaque page clear without changing the file's alpha.
  func background(_ profile: String?) -> NSColor {
    if profile == "display-p3" { return NSColor(displayP3Red: r, green: g, blue: b, alpha: 1) }
    return NSColor(srgbRed: r, green: g, blue: b, alpha: 1)
  }
}

struct DrawFrame: Decodable {
  let id: String?
  let transform: [CGFloat]
  let width, height: CGFloat
  let clip: Bool
  let children: [DrawFrame]

  static func target(in frames: [DrawFrame], at point: CGPoint) -> (id: String, transform: CGAffineTransform)? {
    for frame in frames.reversed() {
      let axes = frame.transform
      guard axes.count == 6 else { continue }
      let transform = CGAffineTransform(a: axes[0], b: axes[1], c: axes[2], d: axes[3], tx: axes[4], ty: axes[5])
      let local = point.applying(transform.inverted())
      let inside = local.x >= 0 && local.y >= 0 && local.x <= frame.width && local.y <= frame.height
      if frame.clip && !inside { continue }
      if let child = target(in: frame.children, at: point) { return child }
      if inside, let id = frame.id { return (id, transform) }
    }
    return nil
  }
}

struct PanePage: Decodable {
  let page: String
  let guides: [CanvasGuide]?
  let pageColor: PagePaint
  let name: String
  let rows: [Layer]
}

struct FontIssue: Decodable, Equatable {
  let family, name, status: String
  let substitute: String?
  let unsupported: Bool
  let layers: Int
}

struct VectorEndpoints: Decodable {
  let kind: String
  let start, end, cap: String?
  let canSwap: Bool?
}

struct VectorVertex: Decodable {
  let index: Int
  let cornerRadius: Double
}

struct OpenVectorPath: Decodable {
  struct Point: Decodable {
    let x, y: CGFloat
    var position: CGPoint { CGPoint(x: x, y: y) }
  }
  struct Endpoint: Decodable {
    let index: Int
    let x, y: CGFloat
    var position: CGPoint { CGPoint(x: x, y: y) }
  }
  struct Segment: Decodable {
    let start, end: Int
    let tangentStart, tangentEnd: Point
  }
  let id: String
  let endpoints: [Endpoint]
  let vertices: [Point]
  let segments: [Segment]

  func outline() -> CGPath {
    let path = CGMutablePath()
    for segment in segments {
      let from = vertices[segment.start], to = vertices[segment.end]
      path.move(to: from.position)
      path.addCurve(to: to.position,
                    control1: CGPoint(x: from.x + segment.tangentStart.x, y: from.y + segment.tangentStart.y),
                    control2: CGPoint(x: to.x + segment.tangentEnd.x, y: to.y + segment.tangentEnd.y))
    }
    return path
  }

  func hits(_ point: CGPoint, scale: CGFloat) -> Bool {
    scale > 0 && outline().copy(strokingWithWidth: 7 / scale, lineCap: .round,
                               lineJoin: .round, miterLimit: 1).contains(point)
  }
}

struct Snapshot: Decodable {
  struct ImageCropWindow: Decodable {
    let x, y, width, height: Double
    var percentages: [Double] { [x, y, width, height].map { $0 * 100 } }
  }
  struct ToolProfile: Decodable {
    let tools: [String]?
    let toolKeys: [String: String]
    let snapGrid: CGFloat?

    func allows(_ tool: String) -> Bool { tools?.contains(tool) ?? true }
  }
  let documentKind, specTarget: String?
  let toolProfile: ToolProfile?
  var boardMode: Bool { documentKind == "board" }
  var fileExtension: String { boardMode ? "jam" : "fig" }
  struct TextLink: Decodable { let type, value: String }
  struct Paragraph: Decodable { let listType: String }
  let listParagraphs: [Paragraph]?
  let listType: String?
  let hangingList: Bool?
  let commonFeatures: [String: Bool]?
  let numberStyle, numberPosition: String?
  let numberStyles, numberPositions: [String]?
  let letterCase, numbers, letterforms, stylisticSets, characterVariants, other: [NamedFeature]?
  let fontSize: Double?
  let sizeBinding: String?
  let lineHeight: PanelTextLength?
  let lineHeightBinding: String?
  let lineHeightMode: String?
  let fontAxes: [PanelFontAxis]?
  let fontFamilies: [String]?
  let fontFamily: String?
  let faceName: String?
  let faceNames: [String]?
  let opticalSizeAuto: Bool?
  let letterSpacing: PanelTextLength?
  let letterSpacingBinding: String?
  let listSpacing, paragraphSpacing, paragraphIndent: Double?
  let textTarget: String?
  let labelText: String?
  var labelTarget: String? {
    if let textTarget { return textTarget }
    guard selection.count == 1, let selected, selected.pathInput == true else { return nil }
    return selected.id
  }
  let bold, italic: Bool?
  let textAutoResize: String?
  let textTruncation: String?
  let maxLines: Double?
  let textDirection, leadingTrim: String?
  let textAlignHorizontal, textAlignVertical: String?
  let textCase, textDecoration, textDecorationStyle: String?
  let textDecorationSkipInk: Bool?
  let textDecorationThickness, textUnderlineOffset: Double?
  let decorationColor: DecorationColor?
  let automaticUnderline: UnderlineMetrics?
  let smallCaps, forcedSmallCaps: Bool?
  let textLink: TextLink?
  let fontIssues: [FontIssue]
  let view: String
  let visit: Int
  let hasPreviousPage, hasNextPage: Bool
  let panePages: [PanePage]?
  let paneVisits: [Int]?
  let guides: [CanvasGuide]?
  let pageColor: PagePaint
  let colorSpace: String?
  // Layer.hit rejects hidden rows. Scan front to back without first
  // copying every visible layer, including for a hit on the front card.
  func layerHit(in index: Int, at point: CGPoint, scale: CGFloat, secondary: Bool = false,
                deep: Bool = false, drill: Bool = false, pendingSelection: [String]? = nil,
                skipConnectors: Bool = false) -> Layer? {
    // Double-click searches inside the plain hit. Only Command looks through it.
    for row in (panePages?[index].rows ?? rows).reversed() {
      if skipConnectors && row.connector != nil { continue }
      let ids = pendingSelection ?? paneSelections?[index] ?? selection
      guard let hit = row.hit(at: point, scale: scale, secondary: secondary, deep: deep,
                              drill: drill, selected: ids, connectorTarget: skipConnectors) else {
        if (row.section == true || row.contents != nil) && row.marqueeScope(at: point, scale: scale) != nil { return nil }
        continue
      }
      if row.section == true || (row.contents != nil && row.ownsGaps != false) { return hit }
      var current = hit, enter = drill
      while current.locked != true, let contents = current.contents {
        let open = contents.contains { part in part.selectionRows.contains { ids.contains($0.id) } }
        guard enter || deep || open, let next = contents.last(where: {
          $0.hit(at: point, scale: scale, secondary: secondary) != nil
        }) else { break }
        current = next
        enter = enter && open
      }
      return current
    }
    return nil
  }
  func visibleLayers(in index: Int) -> [Layer] {
    (panePages?[index].rows ?? rows).filter { $0.hidden != true }
  }
  let metrics: [String: Int]?
  let doc, incarnation: String
  let revision, nodes: Int
  let dirty, framed, tour: Bool
  let page, pageName: String
  let layout: PaneLayout?
  let activePane: Int?
  let paneCameras: [PaneCamera?]?
  let paneSelections: [[String]]?
  let selection: [String]
  let imageTarget: String?
  let imageCropWindow: ImageCropWindow?
  let canVectorizeImage: Bool
  let vectorEndpoints: VectorEndpoints?
  let vectorVertices: [VectorVertex]?
  let openVectorPath: OpenVectorPath?
  let rows: [Layer]
  let drawFrames: [DrawFrame]?
  let images: [Raster]
  let clearedImages: [String]
  let undo, redo: String?
  var selected: Layer? {
    guard let id = selection.first else { return nil }
    return rows.layer(id)
  }
}

struct UnsupportedPage: Error {}

struct VectorizeImageInput: Decodable {
  let id, imageHash: String
  let pngBytes: Data
}

struct Failure: LocalizedError {
  let errorDescription: String?
  init(_ message: String) { errorDescription = message }
}

private struct FontFile: Encodable {
  let path: String
  let size: Int

  // The files macOS lists, for one family or for all of them.
  static func list(_ family: String?) -> [FontFile] {
    let urls: [URL]
    if let family {
      let descriptor = CTFontDescriptorCreateWithAttributes([kCTFontFamilyNameAttribute: family] as CFDictionary)
      let matches = CTFontDescriptorCreateMatchingFontDescriptors(
        descriptor, [kCTFontFamilyNameAttribute] as NSSet) as? [CTFontDescriptor] ?? []
      urls = matches.compactMap { CTFontDescriptorCopyAttribute($0, kCTFontURLAttribute) as? URL }
    } else {
      urls = CTFontManagerCopyAvailableFontURLs() as? [URL] ?? []
    }
    return Set(urls.map(\.path)).sorted().compactMap { path in
      let resolved = URL(fileURLWithPath: path).resolvingSymlinksInPath().path
      let size = (try? FileManager.default.attributesOfItem(atPath: resolved))?[.size] as? Int
      return size.map { FontFile(path: path, size: $0) }
    }
  }

  static func read(_ path: String, from: UInt64, length: Int) throws -> Data {
    let file = try FileHandle(forReadingFrom: URL(fileURLWithPath: path))
    defer { try? file.close() }
    try file.seek(toOffset: from)
    return try file.read(upToCount: length) ?? Data()
  }
}

// Downloads fonts for the engine page while the setting is on. Only Fontsource
// can be asked, over HTTPS, without cookies, credentials or a stored cache.
@MainActor enum OnlineFonts {
  static var allowed = false
  nonisolated static let hosts = ["api.fontsource.org", "cdn.jsdelivr.net"]
  nonisolated static let largest = 8 * 1024 * 1024

  nonisolated static func accepts(_ url: URL?) -> Bool {
    guard let url, let host = url.host else { return false }
    return url.scheme == "https" && hosts.contains(host) && url.port == nil && url.user == nil
  }

  typealias Answer = (status: Int, type: String, data: Data)

  // One download. Its callbacks arrive in order, away from the main thread.
  private final class Download: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let finish: CheckedContinuation<Answer, Error>
    private var data = Data()
    private var refused = false
    init(_ finish: CheckedContinuation<Answer, Error>) { self.finish = finish }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
      completionHandler(OnlineFonts.accepts(request.url) ? request : nil)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
                    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
      let fits = response.expectedContentLength <= Int64(largest)
      refused = !fits
      completionHandler(fits ? .allow : .cancel)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive chunk: Data) {
      guard !refused else { return }
      data.append(chunk)
      if data.count > largest {
        refused = true
        dataTask.cancel()
      }
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
      // An error means no network, and the engine then stops asking for others.
      if refused { return finish.resume(returning: (413, "text/plain", Data())) }
      if let error { return finish.resume(throwing: error) }
      guard let response = task.response as? HTTPURLResponse else { return finish.resume(throwing: Failure("Bad font")) }
      finish.resume(returning: (response.statusCode, response.mimeType ?? "application/octet-stream", data))
    }
  }

  private static let session: URLSession = {
    let config = URLSessionConfiguration.ephemeral
    config.httpCookieStorage = nil
    config.urlCredentialStorage = nil
    config.urlCache = nil
    config.httpShouldSetCookies = false
    config.timeoutIntervalForResource = 15
    // Do not name the app, the Mac or its languages.
    config.httpAdditionalHeaders = ["User-Agent": "Mozilla/5.0", "Accept-Language": "en"]
    return URLSession(configuration: config)
  }()

  static func load(_ url: URL) async throws -> Answer {
    let task = session.dataTask(with: URLRequest(url: url))
    return try await withTaskCancellationHandler {
      try await withCheckedThrowingContinuation { finish in
        task.delegate = Download(finish)
        task.resume()
      }
    } onCancel: { task.cancel() }
  }
}

// Only packaged resources, the font files macOS lists and, while allowed, online
// fonts are addressable. No other user paths or network bridge.
private final class Assets: NSObject, WKURLSchemeHandler {
  static let files = ["engine.js", "canvaskit.wasm", "taffy.wasm", "harfbuzz.wasm", "html-engine.wasm",
                      "InterVariable.ttf", "InterVariable-Italic.ttf", "Inter-SemiBold.ttf", "CaveatVariable.woff2",
                      "OpenPencilEmojiMetrics-Regular.ttf", "NotoNaskhArabic-Regular.ttf"]
  static let folder = Bundle.main.resourceURL!.appendingPathComponent("Engine.bundle")
  private var listed = Set<String>()
  private var reading = Set<ObjectIdentifier>()

  // List and read away from the main thread. A stopped task must not be answered.
  private func font(_ url: URL, _ task: WKURLSchemeTask) {
    let items = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
    let query = Dictionary(items.map { ($0.name, $0.value ?? "") }) { first, _ in first }
    let listing = url.path == "/fonts"
    let path = query["path"] ?? "", from = UInt64(query["from"] ?? ""), length = Int(query["length"] ?? "")
    guard listing || (listed.contains(path) && from != nil && (length ?? 0) > 0) else {
      return task.didFailWithError(Failure("Bad font"))
    }
    let id = ObjectIdentifier(task)
    reading.insert(id)
    Task { @MainActor in
      let result = await Task.detached { () -> Result<(Data, [String]), Error> in
        Result {
          guard listing else { return (try FontFile.read(path, from: from!, length: length!), []) }
          let files = FontFile.list(query["family"])
          return (try JSONEncoder().encode(files), files.map(\.path))
        }
      }.value
      guard reading.remove(id) != nil else { return }
      switch result {
      case .success(let (data, paths)):
        listed.formUnion(paths)
        answer(task, url, listing ? "application/json" : "application/octet-stream", data)
      case .failure(let error): task.didFailWithError(error)
      }
    }
  }

  private var downloads = [ObjectIdentifier: Task<Void, Never>]()
  private func download(_ url: URL, _ task: WKURLSchemeTask) {
    let wanted = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?
      .first { $0.name == "url" }?.value.flatMap(URL.init(string:))
    guard OnlineFonts.allowed, let wanted, OnlineFonts.accepts(wanted) else {
      return answer(task, url, "text/plain", Data(), status: 403)
    }
    let id = ObjectIdentifier(task)
    downloads[id] = Task { @MainActor [weak self] in
      let result: Result<OnlineFonts.Answer, Error>
      do { result = .success(try await OnlineFonts.load(wanted)) } catch { result = .failure(error) }
      guard let self, downloads.removeValue(forKey: id) != nil else { return }
      switch result {
      case .success(let found): answer(task, url, found.type, found.data, status: found.status)
      case .failure(let error): task.didFailWithError(error)
      }
    }
  }
  func stopDownloads() {
    for download in downloads.values { download.cancel() }
  }

  private func answer(_ task: WKURLSchemeTask, _ url: URL, _ type: String, _ data: Data, status: Int = 200) {
    task.didReceive(HTTPURLResponse(url: url, statusCode: status, httpVersion: nil,
      headerFields: ["Content-Type": type, "Content-Length": String(data.count)])!)
    task.didReceive(data)
    task.didFinish()
  }

  func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
    do {
      guard let url = task.request.url, url.host == "local" else { throw Failure("Bad origin") }
      if url.path == "/fonts" || url.path == "/font" { return font(url, task) }
      if url.path == "/online" { return download(url, task) }
      let type: String
      let data: Data
      if url.path == "/index.html" {
        type = "text/html"
        data = Data("""
        <!doctype html><meta http-equiv="Content-Security-Policy"
        content="default-src 'none'; script-src pencil: 'wasm-unsafe-eval';
        connect-src pencil: https://api.iconify.design https://api.unsplash.com https://images.unsplash.com https://api.pexels.com https://images.pexels.com
        wss://broker.emqx.io:8084 wss://public.cloud.shiftr.io wss://broker.hivemq.com:8884 wss://test.mosquitto.org:8081;
        img-src blob:; font-src pencil: data:">
        <script src="start.js"></script>
        """.utf8)
      } else if url.path == "/start.js" {
        type = "text/javascript"
        data = Data("window.loaded = import('./engine.js')".utf8)
      } else {
        let file = url.lastPathComponent
        guard Self.files.contains(file), url.path == "/" + file else { throw Failure("Bad asset") }
        type = file.hasSuffix(".wasm") ? "application/wasm" :
          (file.hasSuffix(".js") ? "text/javascript" : "font/ttf")
        data = try Data(contentsOf: Self.folder.appendingPathComponent(file))
      }
      answer(task, url, type, data)
    } catch { task.didFailWithError(error) }
  }
  func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
    reading.remove(ObjectIdentifier(task))
    downloads.removeValue(forKey: ObjectIdentifier(task))?.cancel()
  }
}

struct CanvasTransferReply: Decodable {
  struct Document: Decodable { let index: Int }
  let state: Snapshot?
  let deferredDocuments: [Document]?
}

@MainActor final class CanvasPasteboard: NSObject, WKScriptMessageHandlerWithReply {
  nonisolated private static let maxBytes = 50 * 1024 * 1024
  private static let readable: [NSPasteboard.PasteboardType] = [
    .html, .string, .png,
    .init("public.svg-image"), .init("public.jpeg"), .init("public.webp"),
    .init("org.webmproject.webp"), .init("com.compuserve.gif"), .init("public.gif"),
    .init("public.avif"), .init("application/x-openpencil-style"),
  ]
  var writer: (id: String, board: NSPasteboard)?

  static func files(on board: NSPasteboard) -> [URL] {
    board.readObjects(forClasses: [NSURL.self], options: [.urlReadingFileURLsOnly: true]) as? [URL] ?? []
  }

  static func isDesign(_ url: URL) -> Bool {
    ["fig", "pen"].contains(url.pathExtension.lowercased())
  }

  static func isMedia(_ url: URL) -> Bool {
    UTType(filenameExtension: url.pathExtension.lowercased())?.conforms(to: .image) == true
  }

  static func entries(on board: NSPasteboard) throws -> [String: String] {
    let change = board.changeCount
    var entries: [String: String] = [:]
    var remaining = maxBytes
    for type in readable where board.types?.contains(type) == true {
      guard let data = board.data(forType: type) else { continue }
      guard data.count <= remaining else { throw Failure("Clipboard payload is too large") }
      remaining -= data.count
      entries[type.rawValue] = data.base64EncodedString()
    }
    guard board.changeCount == change else { throw Failure("Clipboard changed") }
    return entries
  }

  struct File: Encodable {
    let index: Int
    let name: String
    let mimeType: String
    let data: String?
  }

  nonisolated static func read(_ urls: [URL], deferringDesign: Bool) throws -> [File] {
    var remaining = maxBytes
    return try urls.enumerated().map { index, url in
      let ext = url.pathExtension.lowercased()
      let type = UTType(filenameExtension: ext)?.preferredMIMEType ?? "application/octet-stream"
      let name = url.lastPathComponent
      if deferringDesign && ["fig", "pen"].contains(ext) {
        return File(index: index, name: name, mimeType: type, data: nil)
      }
      let fd = url.withUnsafeFileSystemRepresentation { path in
        path.map { Darwin.open($0, O_RDONLY | O_NONBLOCK) } ?? -1
      }
      guard fd >= 0 else { throw Failure("Unable to read transfer file") }
      let file = FileHandle(fileDescriptor: fd, closeOnDealloc: true)
      defer { try? file.close() }
      var info = stat()
      guard fstat(fd, &info) == 0, info.st_mode & S_IFMT == S_IFREG, info.st_size >= 0 else {
        throw Failure("Not a regular transfer file")
      }
      guard info.st_size <= remaining else { throw Failure("File payload is too large") }
      var data = Data()
      while data.count < info.st_size {
        guard let chunk = try file.read(upToCount: min(65536, Int(info.st_size) - data.count)),
              !chunk.isEmpty else { throw Failure("Transfer file changed") }
        data.append(chunk)
      }
      guard (try file.read(upToCount: 1))?.isEmpty != false else { throw Failure("Transfer file changed") }
      remaining -= data.count
      return File(index: index, name: name, mimeType: type, data: data.base64EncodedString())
    }
  }

  func userContentController(_ userContentController: WKUserContentController,
      didReceive message: WKScriptMessage, replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
    guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.absoluteString == "pencil://local/index.html",
          let writer, let body = message.body as? [String: Any], body["id"] as? String == writer.id,
          let data = body["data"] as? [String: String], !data.isEmpty else {
      replyHandler(false, nil)
      return
    }
    let item = NSPasteboardItem()
    var remaining = Self.maxBytes
    for (rawType, encoded) in data {
      let type = NSPasteboard.PasteboardType(rawType)
      guard type == .html || type == .string, let bytes = Data(base64Encoded: encoded),
            bytes.count <= remaining, item.setData(bytes, forType: type) else {
        replyHandler(false, nil)
        return
      }
      remaining -= bytes.count
    }
    self.writer = nil
    writer.board.clearContents()
    replyHandler(writer.board.writeObjects([item]), nil)
  }
}

@MainActor private final class AutomationMessages: NSObject, WKScriptMessageHandlerWithReply, WKScriptMessageHandler {
  weak var engine: Engine?

  private func trusted(_ message: WKScriptMessage) -> Bool {
    message.frameInfo.isMainFrame && message.frameInfo.request.url?.absoluteString == "pencil://local/index.html"
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                             replyHandler: @escaping @MainActor (Any?, String?) -> Void) {
    guard trusted(message), let body = message.body as? [String: Any], let engine else {
      replyHandler(["approved": false], nil)
      return
    }
    if message.name == "runtimeDiagnostics" {
      guard engine.diagnosticsEnabled?() == true else { return replyHandler(false, nil) }
      if body["op"] as? String == "check" {
        return replyHandler(ScopedFileRecords.knownErrorNames, nil)
      }
      guard body["op"] as? String == "record",
            let source = body["source"] as? String, ["window", "rejection"].contains(source),
            let name = body["errorName"] as? String else { return replyHandler(false, nil) }
      let code = body["errorCode"] as? String
      Task {
        guard engine.diagnosticsEnabled?() == true else { return replyHandler(false, nil) }
        do {
          try await ScopedFileRecords.shared.recordRuntimeFailure(source: source, name: name, code: code,
                                                                  in: engine.reportActivity)
          replyHandler(true, nil)
        } catch { replyHandler(false, nil) }
      }
      return
    }
    if message.name == "agentBegin" {
      replyHandler(engine.agent.begin(), nil)
      return
    }
    engine.automationConsent(body) { replyHandler($0, nil) }
  }

  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
    guard trusted(message), let engine else { return }
    if message.name == "figPreparationPhase" {
      if let value = message.body as? String, let phase = FIGPreparation.Phase(rawValue: value) {
        engine.onFIGPhase?(phase)
      }
      return
    }
    if message.name == "roomChanged" {
      guard let body = message.body as? [String: Any], let id = body["id"] as? String,
            engine.room?.id == id else { return }
      if body["documentChanged"] as? Bool == true {
        engine.onRoomDocumentChanged?(body["deletedIds"] as? [String] ?? [])
      }
      else if body["left"] as? Bool == true { engine.room = nil }
      else if let data = try? JSONSerialization.data(withJSONObject: body),
              var status = try? JSONDecoder().decode(RoomStatus.self, from: data) {
        if status.hasDocument && status.comments == nil { status.comments = engine.room?.comments }
        engine.room = status
      }
    } else if message.name == "automationChanged" {
      engine.onAutomationChanged?()
    } else if message.name == "agentTool" {
      guard engine.diagnosticsEnabled?() == true, let body = message.body as? [String: Any],
            let level = body["level"] as? String, let attributes = body["attributes"] as? [String: Any],
            let edit = ScopedFileRecords.EditDiagnostic(level: level, attributes: attributes) else { return }
      Task { try? await ScopedFileRecords.shared.recordEdit(edit, in: engine.reportActivity) }
    } else {
      // Snapshots repeat, including after opt-in. Count only the transition out of streaming.
      let wasStreaming = engine.agent.state?.conversation.last?.state == "streaming"
      engine.agent.receive(message)
      if wasStreaming, engine.diagnosticsEnabled?() == true,
         let state = engine.agent.state?.conversation.last?.state,
         let outcome = ScopedFileRecords.ChatOutcome(rawValue: state) {
        Task { try? await ScopedFileRecords.shared.recordChatOutcome(outcome, in: engine.reportActivity) }
      }
    }
  }
}

struct RoomPeer: Decodable, Equatable {
  struct Point: Decodable, Equatable { let x, y: CGFloat }
  struct Presence: Decodable, Equatable {
    let name: String
    let pageId: String?
    let cursor: Point?
    let viewport: PaneCamera?
    let selection: [String]?
    let color: DecorationColor?
  }

  let peerId: String
  let presence: Presence

  var tint: NSColor {
    guard let color = presence.color else { return .systemBlue }
    return NSColor(srgbRed: color.r, green: color.g, blue: color.b, alpha: 1)
  }
}

struct RoomComment: Decodable, Equatable {
  struct Reply: Decodable, Equatable {
    let id, author, text: String
  }
  let id, pageId, author, text, createdAt: String
  let number: Int
  let pageName, displayPageName, nodeName: String?
  let x, y: CGFloat
  let fill: DecorationColor
  let resolved: Bool
  let replies: [Reply]
}

struct RoomStatus: Decodable, Equatable {
  struct Comments: Decodable, Equatable {
    let threads: [RoomComment]
  }
  let id: String
  let link: String
  let hasDocument: Bool
  let guestName: String
  let peers: [RoomPeer]
  let followedPeerId: String?
  var comments: Comments?
}

@MainActor final class Engine: NSObject, WKNavigationDelegate {
  private let web: WKWebView
  let agent = NativeAgent()
  private let assets = Assets()
  let scopedFiles = ScopedFileBridge()
  private let transferClipboard = CanvasPasteboard()
  private var ready: CheckedContinuation<Void, Error>?
  var onAutomationConsent: (@MainActor ([String: Any], @escaping ([String: Any]) -> Void) -> Void)?
  var onAutomationChanged: (@MainActor () -> Void)?
  var reportActivity = ReportActivity()
  var diagnosticsEnabled: (@MainActor () -> Bool)?
  var onFIGPhase: (@MainActor (FIGPreparation.Phase) -> Void)?
  var onRoomDocumentChanged: (@MainActor ([String]) -> Void)?
  var onRoomChanged: (@MainActor () -> Void)?
  var room: RoomStatus? {
    didSet { if oldValue != room { onRoomChanged?() } }
  }
  private var automationReply: (([String: Any]) -> Void)?
  private var automationClosed = false

  override init() {
    let transferClipboard = self.transferClipboard
    let config = WKWebViewConfiguration()
    if #available(macOS 14.0, *) { config.preferences.inactiveSchedulingPolicy = .none }
    let automation = AutomationMessages()
    config.userContentController.addScriptMessageHandler(automation, contentWorld: .page, name: "automationConsent")
    config.userContentController.add(automation, name: "automationChanged")
    config.userContentController.add(automation, name: "roomChanged")
    config.userContentController.add(automation, name: "figPreparationPhase")
    config.userContentController.addScriptMessageHandler(automation, contentWorld: .page, name: "agentBegin")
    config.userContentController.addScriptMessageHandler(automation, contentWorld: .page, name: "runtimeDiagnostics")
    for name in ["agentRequest", "agentState", "agentEnd", "agentTool"] {
      config.userContentController.add(automation, name: name)
    }
    config.userContentController.addScriptMessageHandler(FontStore(), contentWorld: .page, name: "fontStore")
    config.userContentController.addScriptMessageHandler(scopedFiles, contentWorld: .page, name: "scopedFiles")
    config.userContentController.addScriptMessageHandler(transferClipboard, contentWorld: .page, name: "transferClipboard")
    config.websiteDataStore = .nonPersistent()
    config.setURLSchemeHandler(assets, forURLScheme: "pencil")
    web = WKWebView(frame: .zero, configuration: config)
    super.init()
    automation.engine = self
    agent.web = web
    web.navigationDelegate = self
  }

  func start() async throws {
    for file in Assets.files where !FileManager.default.fileExists(
      atPath: Assets.folder.appendingPathComponent(file).path) {
      throw Failure("Missing engine resource: " + file)
    }
    try await withCheckedThrowingContinuation { continuation in
      ready = continuation
      web.load(URLRequest(url: URL(string: "pencil://local/index.html")!))
    }
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    ready?.resume()
    ready = nil
  }
  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
    ready?.resume(throwing: error)
    ready = nil
  }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
               withError error: Error) {
    self.webView(webView, didFail: navigation, withError: error)
  }
  func close() {
    diagnosticsEnabled = nil
    agent.close()
    closeAutomation()
    onRoomChanged = nil
    onRoomDocumentChanged = nil
    room = nil
    web.evaluateJavaScript("window.closeRoom?.()", completionHandler: nil)
    scopedFiles.close()
    transferClipboard.writer = nil
    ready?.resume(throwing: CancellationError())
    ready = nil
    web.navigationDelegate = nil
    web.stopLoading()
    assets.stopDownloads()
  }

  fileprivate func automationConsent(_ body: [String: Any], reply: @escaping ([String: Any]) -> Void) {
    guard !automationClosed, automationReply == nil, let onAutomationConsent else {
      reply(["approved": false])
      return
    }
    automationReply = reply
    onAutomationConsent(body) { [weak self] decision in self?.replyToAutomation(decision) }
  }

  private func replyToAutomation(_ decision: [String: Any]) {
    let reply = automationReply
    automationReply = nil
    reply?(decision)
  }

  func automationRequest(_ message: [String: Any]) async throws -> [String: Any] {
    guard !automationClosed else { return ["ok": false, "error": ["code": "transport_error"]] }
    let result = try await web.callAsyncJavaScript("""
      await window.loaded;
      return JSON.stringify(await window.automationExchange(message));
      """, arguments: ["message": message], in: nil, contentWorld: .page)
    guard let json = result as? String,
          let reply = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else {
      throw Failure("Invalid automation reply")
    }
    return reply
  }

  func closeAutomation() {
    guard !automationClosed else { return }
    automationClosed = true
    onAutomationConsent = nil
    onAutomationChanged = nil
    replyToAutomation(["approved": false])
    web.evaluateJavaScript("window.automationExchange?.({ op: 'automationClose' })", completionHandler: nil)
  }

  func cancelTransfer(_ id: String) {
    transferClipboard.writer = nil
    web.evaluateJavaScript("window.cancelTransfer?.(" + String(reflecting: id) + ")", completionHandler: nil)
  }

  func cancelIconSearch() {
    web.evaluateJavaScript("window.cancelIconSearch?.()", completionHandler: nil)
  }

  func cancelPhotoSearch() {
    web.evaluateJavaScript("window.cancelPhotoSearch?.()", completionHandler: nil)
  }

  func transfer(_ message: [String: Any], id: String, writingTo board: NSPasteboard?, pasteInPlace: Bool = false) async throws -> CanvasTransferReply {
    if let board { transferClipboard.writer = (id, board) }
    defer { transferClipboard.writer = nil }
    var message = message
    if pasteInPlace { message["pasteInPlace"] = true }
    return try await request(message)
  }
  // Ends the downloads of a request under way. It then draws what it has.
  func stopOnlineFonts() {
    assets.stopDownloads()
    web.evaluateJavaScript("dispatchEvent(new Event('stoponlinefonts'))", completionHandler: nil)
  }

  // Each preedit replaces the original range. It never edits the graph
  // and must not be based on pixels from the previous preedit.
  func preview(_ replacement: String, in base: LabelSelection, selected: NSRange,
               state: Snapshot, textSession: String) async throws -> LabelPreview {
    guard let id = state.labelTarget, base.start >= 0, base.end <= base.text.utf16.count,
          selected.location >= 0, selected.location <= replacement.utf16.count,
          selected.length >= 0, selected.length <= replacement.utf16.count - selected.location
      else { throw Failure("Invalid marked text range") }
    let text = (base.text as NSString).replacingCharacters(
      in: NSRange(location: base.start, length: base.end - base.start), with: replacement)
    let change: [String: Any] = ["start": base.start, "end": base.end, "text": replacement]
    let start = base.start + selected.location, end = start + selected.length
    var message: [String: Any] = ["op": "draftText", "id": id, "revision": state.revision,
      "visit": state.visit, "textSession": textSession, "text": text, "start": start, "end": end]
    if state.textTarget == id { message["changes"] = [change] }
    let draft: LabelDraft = try await request(message)
    let selection = LabelSelection(caseStyle: nil, textLink: nil, caret: draft.caret, offset: end, anchor: start,
      text: text, axes: draft.box.axes ?? base.axes, rects: draft.rects, pathCaret: draft.pathCaret, pathQuads: draft.pathQuads)
    return LabelPreview(box: draft.box, id: id, rasterId: draft.rasterId ?? id,
                        selection: selection, image: draft.images.first)
  }

  func prepareVectorizeImage(_ id: String, revision: Int, visit: Int) async throws -> VectorizeImageInput? {
    try await request(["op": "prepareVectorizeImage", "id": id, "revision": revision, "visit": visit])
  }

  func addRoomComment(text: String, roomId: String, pageId: String, visit: Int, at point: CGPoint) async throws -> Bool {
    try await request(["op": "addRoomComment", "roomId": roomId, "pageId": pageId,
                       "visit": visit, "x": point.x, "y": point.y, "text": text])
  }

  func addRoomReply(text: String, roomId: String, pageId: String, visit: Int, threadId: String,
                    replyToResolved: Bool) async throws -> Bool {
    try await request(["op": "addRoomComment", "roomId": roomId, "pageId": pageId,
                       "visit": visit, "threadId": threadId, "text": text, "replyToResolved": replyToResolved])
  }

  func setRoomCommentResolved(_ resolved: Bool, roomId: String, pageId: String, visit: Int,
                              threadId: String, pane: Int? = nil) async throws -> Bool {
    var message: [String: Any] = ["op": resolved ? "roomResolveComment" : "roomReopenComment",
                                  "roomId": roomId, "pageId": pageId, "visit": visit, "threadId": threadId]
    if let pane { message["pane"] = pane }
    return try await request(message)
  }

  func deleteRoomComment(roomId: String, pageId: String, visit: Int, threadId: String, pane: Int) async throws -> Bool {
    try await request(["op": "roomDeleteComment", "roomId": roomId, "pageId": pageId, "visit": visit,
                       "threadId": threadId, "pane": pane])
  }

  func deleteRoomReply(roomId: String, pageId: String, visit: Int, threadId: String, replyId: String, pane: Int) async throws -> Bool {
    try await request(["op": "roomDeleteReply", "roomId": roomId, "pageId": pageId, "visit": visit,
                       "threadId": threadId, "replyId": replyId, "pane": pane])
  }

  func request<T: Decodable>(_ request: [String: Any]) async throws -> T {
    var message = request
    message["fontCacheVersion"] = FontStore.version
    message["onlineFonts"] = OnlineFonts.allowed
    let result = try await web.callAsyncJavaScript("""
      try { await window.loaded; return await window.exchange(message) }
      catch (error) { return { failure: String(error) } }
      """, arguments: ["message": message], in: nil, contentWorld: .page)
    if (result as? [String: Bool])?["unsupportedPage"] == true { throw UnsupportedPage() }
    guard let json = result as? String else {
      throw Failure((result as? [String: String])?["failure"] ?? "Engine unavailable")
    }
    return try JSONDecoder().decode(T.self, from: Data(json.utf8))
  }
}

struct PanelTextLength: Decodable {
  let value: Double
  let unit: String
}

struct PanelFontAxis: Decodable {
  let tag, name: String
  let min, max, value: Double
}
