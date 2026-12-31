import CoreGraphics

/// Indices into the pane's filtered list and the mean of their bubble centers.
struct RoomPinCluster {
  private static let gap: CGFloat = 28
  let members: [Int]
  let center: CGPoint

  private init(_ members: [Int], in points: [CGPoint]) {
    self.members = members
    let sum = members.reduce(into: CGPoint.zero) { result, index in
      result.x += points[index].x
      result.y += points[index].y
    }
    center = CGPoint(x: sum.x / CGFloat(members.count), y: sum.y / CGFloat(members.count))
  }

  static func clusters(_ points: [CGPoint], excluding open: Int? = nil) -> [RoomPinCluster] {
    func crowds(_ a: CGPoint, _ b: CGPoint) -> Bool {
      abs(a.x - b.x) < gap && abs(a.y - b.y) < gap
    }

    // As in usePinClusters, a new member can bridge several distant groups.
    var linked = [[Int]]()
    for index in points.indices where index != open {
      let near = linked.indices.filter { group in
        linked[group].contains { crowds(points[$0], points[index]) }
      }
      var joined = near.flatMap { linked[$0] }
      for group in near.reversed() { linked.remove(at: group) }
      joined.append(index)
      linked.append(joined)
    }

    // Core's groupMarks takes the first overlapping center. A new mean can
    // reach an earlier mark, so repeat until stable, weighting each pin once.
    var groups = linked.map { RoomPinCluster($0, in: points) }
    while true {
      var merged = [RoomPinCluster]()
      for group in groups {
        if let index = merged.firstIndex(where: { crowds($0.center, group.center) }) {
          merged[index] = RoomPinCluster(merged[index].members + group.members, in: points)
        } else {
          merged.append(group)
        }
      }
      if merged.count == groups.count { return groups.filter { $0.members.count > 1 } }
      groups = merged
    }
  }

  // Match clusterView and Core's fitViewport in document space. The count's
  // screen center includes the bubble offset and need not bisect the tips.
  static func camera(for tips: [CGPoint], in size: CGSize) -> PaneCamera? {
    guard tips.count > 1, size.width > 0, size.height > 0 else { return nil }
    var bounds = CGRect.null
    var nearest = CGFloat.infinity
    for (index, tip) in tips.enumerated() {
      bounds = bounds.union(CGRect(origin: tip, size: .zero))
      for other in tips[..<index] {
        nearest = min(nearest, max(abs(tip.x - other.x), abs(tip.y - other.y)))
      }
    }
    // Core drops all four selection insets when either dimension is too small.
    let inset = size.width > 100 && size.height > 110
    let width = inset ? size.width - 100 : size.width
    let height = inset ? size.height - 110 : size.height
    let fit = min(width / bounds.width, height / bounds.height)
    let cap = nearest > 0 ? gap * 1.25 / nearest : 256
    let zoom = max(0.02, min(256, cap, fit))
    return PaneCamera(x: bounds.midX - (inset ? 10 : 0) / zoom,
                      y: bounds.midY - (inset ? 5 : 0) / zoom, zoom: zoom)
  }
}
