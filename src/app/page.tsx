export default function Home() {
  const appName = process.env.NEXT_PUBLIC_APP_NAME || "Hearth";

  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-2 p-8">
      <h1 className="text-3xl font-semibold tracking-tight">{appName}</h1>
      <p className="text-muted-foreground">Self-hosted household operations</p>
    </main>
  );
}
