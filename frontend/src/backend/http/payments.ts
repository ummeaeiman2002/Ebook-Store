export async function POST() {
  return Response.json(
    { error: "Payment integration is not configured." },
    { status: 501 },
  );
}
