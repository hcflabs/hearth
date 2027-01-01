/**
 * Client-facing shapes for the room design catalog API (`/api/v1/properties/
 * :propertyId/rooms`, `/api/v1/rooms/:roomId`, ...). Dates arrive as ISO
 * strings because the payload crosses JSON.
 */

export type RoomType =
  | "living_room"
  | "bedroom"
  | "kitchen"
  | "dining_room"
  | "bathroom"
  | "office"
  | "hallway"
  | "laundry"
  | "garage"
  | "basement"
  | "attic"
  | "outdoor"
  | "other";

export type RoomChangeStatus = "dreaming" | "planned" | "in_progress" | "done";

export type RoomMediaCategory = "inspiration" | "other";

export interface RoomSummary {
  id: string;
  propertyId: string;
  name: string;
  roomType: RoomType;
  notes: string | null;
  paintColor: string | null;
  paintColorHex: string | null;
  paintBrand: string | null;
  paintFinish: string | null;
  paintCode: string | null;
  sortOrder: number;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface DesignEntry {
  id: string;
  propertyId: string;
  roomId: string;
  title: string;
  description: string | null;
  status: RoomChangeStatus;
  projectId: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export interface RoomMediaView {
  id: string;
  roomId: string;
  category: RoomMediaCategory;
  filename: string;
  caption: string | null;
  mimeType: string;
  sizeBytes: number;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  hasThumbnail: boolean;
  contentUrl: string;
  thumbnailUrl: string | null;
}

export interface RoomProjectLinkView {
  id: string;
  roomId: string;
  kind: "internal" | "external";
  projectId: string | null;
  projectName: string | null;
  projectStatus: string | null;
  url: string | null;
  title: string;
  createdAt: string;
}

export interface RoomDetail extends RoomSummary {
  designEntries: DesignEntry[];
  inspirationPhotos: RoomMediaView[];
  otherPhotos: RoomMediaView[];
  projectLinks: RoomProjectLinkView[];
}

export interface RoomWriteInput {
  name: string;
  roomType?: RoomType;
  notes?: string | null;
  paintColor?: string | null;
  paintColorHex?: string | null;
  paintBrand?: string | null;
  paintFinish?: string | null;
  paintCode?: string | null;
}

export interface DesignEntryWriteInput {
  title: string;
  description?: string | null;
  status?: RoomChangeStatus;
  projectId?: string | null;
}

export interface ProjectLinkWriteInput {
  projectId?: string | null;
  url?: string | null;
  title?: string | null;
}

export interface ProjectOption {
  id: string;
  name: string;
  status: string;
}

/** Result of GET /api/v1/rooms/selectable (inventory room picker source). */
export interface SelectableRoomsResponse {
  houses: Array<{
    propertyId: string;
    propertyName: string;
    propertySlug: string;
    rooms: Array<{
      id: string;
      name: string;
      roomType: RoomType;
      paintColor: string | null;
      paintColorHex: string | null;
    }>;
  }>;
  total: number;
}
