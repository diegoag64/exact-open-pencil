import { SceneGraph } from "@open-pencil/scene-graph";
export async function rectangleX(): Promise<number> {
  const graph = new SceneGraph();
  const rect = graph.createNode("RECTANGLE", graph.getPages()[0].id, {x:20,y:20,width:80,height:60});
  graph.updateNode(rect.id, {x:rect.x+40});
  return graph.getNode(rect.id)!.x;
}
