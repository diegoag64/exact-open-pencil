export async function rectangleX(): Promise<number> {
  const rectangle = { x: 20, y: 20, width: 80, height: 60 };
  rectangle.x += 40;
  return rectangle.x;
}
