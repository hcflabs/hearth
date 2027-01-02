import { createCredentialUser } from "@/server/auth/users";

async function main() {
  const email = process.argv[2] ?? "sidebar-check@hearth.test";
  const password = "sidebar-check-password";

  const user = await createCredentialUser({
    email,
    name: "Sidebar Check",
    password,
    role: "admin",
  });
  console.log(user.id, email, password);
}

void main();
