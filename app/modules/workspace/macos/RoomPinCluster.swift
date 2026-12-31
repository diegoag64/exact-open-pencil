import CoreGraphics

/// Indices into the pane's filtered list and the mean of their bubble centers.
struct RoomPinCluster {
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
      abs(a.x - b.x) < 28 && abs(a.y - b.y) < 28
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
}
