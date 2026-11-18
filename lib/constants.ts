export const COMPLAINT_CATEGORIES = [
  "Plumbing",
  "Electrical",
  "Wi-Fi",
  "Cleaning",
  "Food",
  "Furniture",
  "Security",
  "Other",
] as const;

export const COMPLAINT_STATUS = {
  open: { label: "Open", tone: "danger" },
  in_progress: { label: "In progress", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
} as const;

export type ComplaintStatus = keyof typeof COMPLAINT_STATUS;

export const DOC_TYPES = [
  { key: "id_proof", label: "ID proof (Aadhaar / PAN / passport)" },
  { key: "agreement", label: "Rental agreement" },
  { key: "photo", label: "Photo" },
] as const;

export const MAX_DOC_BYTES = 5 * 1024 * 1024;

// ---------------------------------------------------------------- rooms and prices

/** Rooms are 1 to 5 sharing. */
export const MAX_BEDS = 5;
export const SHARINGS = [1, 2, 3, 4, 5] as const;

export function roomTypeLabel(sharing: number, ac: boolean) {
  return `${sharing === 1 ? "Single" : `${sharing}-sharing`} · ${ac ? "AC" : "Non-AC"}`;
}

export const GENDERS = { men: "Men", women: "Women", coed: "Co-ed" } as const;
export type Gender = keyof typeof GENDERS;

export const AMENITY_SUGGESTIONS = [
  "3 meals a day",
  "Wi-Fi",
  "Washing machine",
  "RO drinking water",
  "Power backup",
  "Daily housekeeping",
  "CCTV",
  "Two-wheeler parking",
  "Hot water",
  "Fridge",
  "Lift",
  "Attached bathroom",
] as const;

export const MAX_PHOTOS = 8;
export const MAX_PHOTO_BYTES = 4 * 1024 * 1024;

// ---------------------------------------------------------------- expenses

export const EXPENSE_CATEGORIES = {
  groceries: "Groceries",
  gas: "Gas cylinders",
  salary: "Staff salaries",
  electricity_board: "Electricity board bill",
  water: "Water",
  internet: "Internet",
  repairs: "Repairs",
  building_rent: "Building rent",
  other: "Other",
} as const;
export type ExpenseCategory = keyof typeof EXPENSE_CATEGORIES;
