/**
 * Fixed identities and route-worthy ids for the static demo dataset.
 *
 * Shared between the build-time seeder, `generateStaticParams`, and the
 * browser-side mock API so deep links generated during `next build` resolve
 * to the same records the mock serves. Nothing here contains secrets.
 */

export const DEMO_ADMIN = {
  id: "demo-user-maya",
  name: "Maya Chen",
  email: "maya@hearth.demo",
  role: "admin",
} as const;

export const DEMO_MEMBER = {
  id: "demo-user-sam",
  name: "Sam Rivera",
  email: "sam@hearth.demo",
  role: "user",
} as const;

export const DEMO_SESSION_ID = "demo-session-maya";

export const DEMO_PROPERTIES = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    slug: "willow-creek",
    name: "Willow Creek House",
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    slug: "blue-pine",
    name: "Blue Pine Cabin",
  },
] as const;

export const DEMO_PROPERTY_SLUGS: string[] = DEMO_PROPERTIES.map((property) => property.slug);

export const DEMO_ITEM_IDS: Record<string, string[]> = {
  "willow-creek": [
    "10000000-0000-4000-8000-000000000001",
    "10000000-0000-4000-8000-000000000002",
    "10000000-0000-4000-8000-000000000003",
    "10000000-0000-4000-8000-000000000004",
    "10000000-0000-4000-8000-000000000005",
    "10000000-0000-4000-8000-000000000006",
  ],
  "blue-pine": [
    "10000000-0000-4000-8000-000000000101",
    "10000000-0000-4000-8000-000000000102",
  ],
};

export const DEMO_DATASET_IDS: Record<string, string[]> = {
  "willow-creek": [
    "70000000-0000-4000-8000-000000000001",
    "70000000-0000-4000-8000-000000000002",
  ],
  "blue-pine": ["70000000-0000-4000-8000-000000000101"],
};

export const DEMO_METRIC_IDS: Record<string, string[]> = {
  "willow-creek": [
    "60000000-0000-4000-8000-000000000001",
    "60000000-0000-4000-8000-000000000002",
    "60000000-0000-4000-8000-000000000003",
  ],
  "blue-pine": ["60000000-0000-4000-8000-000000000101"],
};

export const DEMO_PROJECT_IDS: Record<string, string[]> = {
  "willow-creek": ["50000000-0000-4000-8000-000000000001"],
  "blue-pine": ["50000000-0000-4000-8000-000000000002"],
};

export const DEMO_ROOM_IDS: Record<string, string[]> = {
  "willow-creek": [
    "40000000-0000-4000-8000-000000000001",
    "40000000-0000-4000-8000-000000000002",
  ],
  "blue-pine": ["40000000-0000-4000-8000-000000000101"],
};

export const DEMO_PROPERTY_IDS: string[] = DEMO_PROPERTIES.map((property) => property.id);

export const DEMO_PET_IDS = [
  "90000000-0000-4000-8000-000000000001",
  "90000000-0000-4000-8000-000000000002",
] as const;

export const DEMO_INVITE_TOKEN = "demo-invite-token";

/** sha256("demo-invite-token") — matches hashToken() in invitations service. */
export const DEMO_INVITE_TOKEN_HASH =
  "3aa030fe3ebc63be729f46fc6282b1cf4e85abe555eb1acda2a9b895a2fb70e8";

export const DEMO_INVITE_TOKENS: string[] = [DEMO_INVITE_TOKEN];

export const DEMO_LABELED_ASSET = "/demo/placeholder.svg";
