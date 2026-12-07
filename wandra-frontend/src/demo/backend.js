// In-browser stand-in for the Django API, used when the site is built with
// REACT_APP_DEMO=true (e.g. the free GitHub Pages deployment, which can only
// serve static files). It follows the same URLs, rules and JSON shapes as
// wandra-backend, and keeps its data in this browser's localStorage, so every
// feature (accounts, cart, checkout, bookings, reviews, wishlist, blog posts,
// comments, likes and photo uploads) works without a server.
import { hotel_list, tourCardData, gridData } from "../components/Database/data";
import { HotelRoomData, HOTEL_INVENTORY } from "../components/Database/SingleHotel";
import seedPosts from "./seedPosts.json";

const DB_KEY = "wandraDemoDB";
const DB_VERSION = 1;
const CATEGORIES = ["Beach", "Nature", "Culture", "Adventure", "Food", "Tips"];
const MAX_NIGHTS = 30;
const MAX_TICKETS = 20;
const SEATS_PER_DATE = 30;
const MAX_WISHLIST = 200;

/* ---------- Catalog (same rules as scripts/export-catalog.mjs) ---------- */
const titleCase = (s) => String(s).toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
const hotelOf = (roomId) => (roomId <= 3 ? 1 : Math.floor(roomId / 10));

const TOURS = Object.fromEntries(tourCardData.map((t) => [t.id, { id: t.id, title: t.title, price: t.price, image: t.img }]));
const HOTELS = Object.fromEntries(hotel_list.map((h) => [h.id, { id: h.id, name: h.name, price: h.price, image: h.src }]));
const DESTINATIONS = Object.fromEntries(gridData.map((d) => [d.id, { id: d.id, name: d.name }]));
const ROOMS = Object.fromEntries(
  HotelRoomData.map((room) => {
    const hotel = hotelOf(room.id);
    const stock = HOTEL_INVENTORY.find((i) => i.roomid === room.id && i.hotelid === hotel);
    return [room.id, { id: room.id, hotel, name: titleCase(room.type), price: room.price, quantity: stock ? stock.roomquantity : 10 }];
  })
);

/* ---------- Dates (trips use Bangladesh's calendar, like the server) ---------- */
const dhakaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" });
const today = () => dhakaDate.format(new Date());
function addDays(iso, days) {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
const now = () => new Date().toISOString();

function uuid() {
  if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}
const randomToken = () => uuid().replace(/-/g, "") + uuid().replace(/-/g, "").slice(0, 8);

async function hashPassword(password, salt) {
  const text = `${salt}:${password}`;
  if (window.crypto && window.crypto.subtle && window.TextEncoder) {
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  let h = 5381; // fallback for very old browsers / insecure contexts
  for (let i = 0; i < text.length; i += 1) h = (h * 33) ^ text.charCodeAt(i);
  return `djb2-${(h >>> 0).toString(16)}`;
}

/* ---------- Storage ---------- */
let cache = null;

function emptyDB() {
  return {
    version: DB_VERSION,
    seq: {},
    users: [],
    tokens: {},
    profiles: {},
    images: {},
    posts: [],
    likes: [],
    comments: [],
    cart: [],
    bookings: [],
    reviews: [],
    wishlist: [],
    orders: [],
    resets: {},
  };
}

function nextId(db, table) {
  db.seq[table] = (db.seq[table] || 0) + 1;
  return db.seq[table];
}

function load() {
  if (cache) return cache;
  try {
    const raw = window.localStorage.getItem(DB_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (parsed && parsed.version === DB_VERSION) {
      cache = parsed;
      return cache;
    }
  } catch (e) {
    // corrupted or blocked storage: start fresh
  }
  cache = null;
  return null;
}

function save(db) {
  cache = db;
  try {
    window.localStorage.setItem(DB_KEY, JSON.stringify(db));
  } catch (e) {
    throw new HttpError(507, "This browser's storage is full. Delete a post or two with photos and try again.");
  }
}

// Starter content so a fresh visitor sees a lived-in site: the blog posts
// from the backend's seed migration, some reviews and a demo account with
// one finished and one upcoming trip.
async function seed() {
  const db = emptyDB();
  const salt = randomToken().slice(0, 12);
  const addUser = async (username, email, password, first = "", last = "") => {
    const id = nextId(db, "users");
    const s = `${salt}${id}`;
    db.users.push({ id, username, email, first_name: first, last_name: last, salt: s, password: await hashPassword(password, s), is_staff: false, joined: now() });
    db.profiles[id] = { gender: "", birthday: null, phone: "", address: "", avatar: null };
    return id;
  };
  const demoId = await addUser("demo", "demo@wandra.app", "wandra123", "Demo", "Traveller");
  const others = {};
  for (const name of ["Fahim", "Sakib", "Eshen", "Taskin", "Nadia", "Rafi"]) {
    // Seeded authors can't log in: their password is random.
    others[name] = await addUser(name, `${name.toLowerCase()}@example.com`, randomToken());
  }
  db.profiles[demoId] = { ...db.profiles[demoId], phone: "+8801700000000", address: "Dhanmondi, Dhaka", gender: "", birthday: null };

  seedPosts.forEach((p) => {
    db.posts.push({
      id: nextId(db, "posts"),
      author_id: null,
      author_name: p.author_name,
      title: p.title,
      body: p.body,
      categories: p.categories,
      image_id: null,
      image_path: p.image_path,
      created_at: p.created_at,
      updated_at: p.created_at,
    });
  });
  db.posts.sort((a, b) => b.created_at.localeCompare(a.created_at));
  const firstPost = db.posts[0];
  if (firstPost) {
    [others.Nadia, others.Rafi, others.Sakib].forEach((u) => db.likes.push({ post: firstPost.id, user: u }));
    db.comments.push({ id: nextId(db, "comments"), post: firstPost.id, user: others.Nadia, body: "Chera Dwip at low tide is magical. Great tips!", created_at: firstPost.created_at });
  }

  const review = (user, kind, refId, rating, text, daysAgo) =>
    db.reviews.push({ id: nextId(db, "reviews"), user, kind, tour: kind === "tour" ? refId : null, hotel: kind === "hotel" ? refId : null, rating, text, created_at: `${addDays(today(), -daysAgo)}T10:00:00Z` });
  review(others.Fahim, "tour", 1, 5, "Well organised from start to finish. The guide knew every corner of the island.", 20);
  review(others.Nadia, "tour", 1, 4, "Beautiful trip and good food. The ship was a little crowded.", 34);
  review(others.Rafi, "tour", 2, 4, "Great value for money and a friendly team.", 12);
  review(others.Sakib, "hotel", 1, 5, "Sea view rooms are worth every taka. Spotless and quiet.", 8);
  review(others.Eshen, "hotel", 2, 4, "Comfortable stay close to the beach.", 15);

  // The demo account: a finished tour (so it can be reviewed) and an upcoming hotel stay.
  const reference = uuid();
  const tour = TOURS[3];
  if (tour) {
    db.bookings.push({
      id: nextId(db, "bookings"), user: demoId, kind: "tour", tour: tour.id, room: null, quantity: 2,
      checkin: addDays(today(), -10), checkout: null, contact_name: "Demo Traveller", contact_email: "demo@wandra.app",
      contact_phone: "+8801700000000", unit_price_paid: tour.price, total: tour.price * 2, status: "confirmed",
      reference, created_at: `${addDays(today(), -25)}T09:00:00Z`, cancelled_at: null,
    });
  }
  const room = ROOMS[21] || Object.values(ROOMS)[0];
  if (room) {
    db.bookings.push({
      id: nextId(db, "bookings"), user: demoId, kind: "hotel", tour: null, room: room.id, quantity: 1,
      checkin: addDays(today(), 14), checkout: addDays(today(), 16), contact_name: "", contact_email: "",
      contact_phone: "", unit_price_paid: room.price, total: room.price * 2, status: "confirmed",
      reference: uuid(), created_at: `${addDays(today(), -2)}T09:00:00Z`, cancelled_at: null,
    });
  }
  db.wishlist.push({ id: nextId(db, "wishlist"), user: demoId, kind: "destination", ref_id: 8, created_at: now() });
  return db;
}

let seeding = null;
async function getDB() {
  const existing = load();
  if (existing) return existing;
  if (!seeding) {
    seeding = seed().then((db) => {
      save(db);
      seeding = null;
      return db;
    });
  }
  return seeding;
}

/* ---------- Helpers ---------- */
class HttpError extends Error {
  constructor(status, data) {
    super(typeof data === "string" ? data : "error");
    this.status = status;
    this.data = typeof data === "string" ? { detail: data } : data;
  }
}
const fail = (status, data) => {
  throw new HttpError(status, data);
};
const notFound = (what) => fail(404, `${what} not found.`);

function requireUser(user) {
  if (!user) fail(401, "Authentication credentials were not provided.");
  return user;
}

const userById = (db, id) => db.users.find((u) => u.id === id) || null;
const imageUrl = (db, id) => (id && db.images[id] ? db.images[id].url : null);

function validatePassword(password, username = "", email = "") {
  const errors = [];
  if (!password || password.length < 8) errors.push("This password is too short. It must contain at least 8 characters.");
  if (/^\d+$/.test(password || "")) errors.push("This password is entirely numeric.");
  const common = ["password", "password1", "12345678", "123456789", "qwerty123", "iloveyou", "11111111", "abc12345"];
  if (common.includes(String(password).toLowerCase())) errors.push("This password is too common.");
  const lower = String(password).toLowerCase();
  if ((username && lower.includes(username.toLowerCase()) && username.length >= 3) || (email && lower === email.toLowerCase()))
    errors.push("The password is too similar to the username.");
  return errors;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^\+?[\d\s-]{7,15}$/;

function session(db, user) {
  let token = Object.keys(db.tokens).find((t) => db.tokens[t] === user.id);
  if (!token) {
    token = randomToken();
    db.tokens[token] = user.id;
  }
  return { token, user: { id: user.id, username: user.username, email: user.email } };
}

function findUser(db, identifier) {
  const id = String(identifier || "").trim();
  if (!id.includes("@")) {
    const exact = db.users.find((u) => u.username === id);
    if (exact) return exact;
  }
  const key = id.includes("@") ? "email" : "username";
  const matches = db.users.filter((u) => u[key].toLowerCase() === id.toLowerCase());
  return matches.length === 1 ? matches[0] : null;
}

/* ---------- Auth ---------- */
async function register(db, body) {
  const username = String(body.username || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const errors = {};
  if (!username) errors.username = ["This field may not be blank."];
  else if (!/^[\w.@+-]+$/.test(username) || username.length > 150)
    errors.username = ["Enter a valid username. This value may contain only letters, numbers, and @/./+/-/_ characters."];
  else if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase()))
    errors.username = ["A user with that username already exists."];
  if (!EMAIL.test(email)) errors.email = ["Enter a valid email address."];
  else if (db.users.some((u) => u.email.toLowerCase() === email)) errors.email = ["An account with this email already exists."];
  if (Object.keys(errors).length) fail(400, errors);
  const problems = validatePassword(password, username, email);
  if (problems.length) fail(400, { password: problems });
  const id = nextId(db, "users");
  const salt = randomToken().slice(0, 16);
  const user = { id, username, email, first_name: "", last_name: "", salt, password: await hashPassword(password, salt), is_staff: false, joined: now() };
  db.users.push(user);
  db.profiles[id] = { gender: "", birthday: null, phone: "", address: "", avatar: null };
  return [201, session(db, user)];
}

async function login(db, body) {
  if (!String(body.username || "").trim()) fail(400, { username: ["This field may not be blank."] });
  if (!body.password) fail(400, { password: ["This field may not be blank."] });
  const user = findUser(db, body.username);
  if (!user || (await hashPassword(String(body.password), user.salt)) !== user.password) fail(400, "Invalid username or password.");
  return [200, session(db, user)];
}

function signOutEverywhere(db, user) {
  Object.keys(db.tokens).forEach((t) => {
    if (db.tokens[t] === user.id) delete db.tokens[t];
  });
}

async function changePassword(db, user, body) {
  if ((await hashPassword(String(body.current_password || ""), user.salt)) !== user.password)
    fail(400, { current_password: ["Your current password is incorrect."] });
  if (body.current_password === body.new_password) fail(400, { new_password: ["Choose a password you haven't used here before."] });
  const problems = validatePassword(String(body.new_password || ""), user.username, user.email);
  if (problems.length) fail(400, { new_password: problems });
  user.salt = randomToken().slice(0, 16);
  user.password = await hashPassword(String(body.new_password), user.salt);
  signOutEverywhere(db, user);
  return [200, session(db, user)];
}

// There's no email server in the browser, so the reply carries the reset
// link that would have been emailed.
function resetRequest(db, body) {
  const email = String(body.email || "").trim();
  if (!EMAIL.test(email)) fail(400, { email: ["Enter a valid email address."] });
  const user = db.users.find((u) => u.email.toLowerCase() === email.toLowerCase());
  const generic = "If an account uses that email, we've sent a link to reset the password. Check your inbox and spam folder.";
  if (!user) return [200, { detail: generic }];
  const token = randomToken();
  db.resets[token] = { user: user.id, expires: Date.now() + 3600 * 1000, stamp: user.password };
  const link = `/reset-password?uid=${user.id}&token=${token}`; // an in-app route
  return [200, { detail: "Demo site: no email is sent. Use the link below to choose a new password.", resetLink: link }];
}

async function resetConfirm(db, body) {
  const entry = db.resets[body.token];
  const user = entry && String(entry.user) === String(body.uid) ? userById(db, entry.user) : null;
  if (!user || entry.expires < Date.now() || entry.stamp !== user.password)
    fail(400, "This reset link is invalid or has expired. Request a new one.");
  const problems = validatePassword(String(body.new_password || ""), user.username, user.email);
  if (problems.length) fail(400, { new_password: problems });
  user.salt = randomToken().slice(0, 16);
  user.password = await hashPassword(String(body.new_password), user.salt);
  delete db.resets[body.token];
  signOutEverywhere(db, user);
  return [200, session(db, user)];
}

function profileData(db, user) {
  const p = db.profiles[user.id] || {};
  return {
    username: user.username,
    email: user.email,
    firstname: user.first_name,
    lastname: user.last_name,
    gender: p.gender || "",
    birthday: p.birthday || null,
    phone: p.phone || "",
    address: p.address || "",
    avatar: imageUrl(db, p.avatar),
  };
}

function updateProfile(db, user, body) {
  const p = db.profiles[user.id] || (db.profiles[user.id] = {});
  const errors = {};
  if ("firstname" in body) user.first_name = String(body.firstname || "").trim().slice(0, 150);
  if ("lastname" in body) user.last_name = String(body.lastname || "").trim().slice(0, 150);
  if ("phone" in body) {
    const phone = String(body.phone || "").trim();
    if (phone && !/^(\+?[\d\s-]{7,15})?$/.test(phone)) errors.phone = ["Enter a valid phone number."];
    else p.phone = phone;
  }
  if ("address" in body) p.address = String(body.address || "").trim();
  if ("gender" in body) p.gender = body.gender || "";
  if ("birthday" in body) {
    if (body.birthday && !isDate(body.birthday)) errors.birthday = ["Date has wrong format. Use YYYY-MM-DD."];
    else if (body.birthday && body.birthday > today()) errors.birthday = ["Birthday can't be in the future."];
    else p.birthday = body.birthday || null;
  }
  if ("avatar_id" in body) {
    const img = body.avatar_id ? db.images[body.avatar_id] : null;
    if (body.avatar_id && (!img || img.owner !== user.id)) errors.avatar_id = ["Upload the image first."];
    else p.avatar = body.avatar_id || null;
  }
  if (Object.keys(errors).length) fail(400, errors);
  return [200, profileData(db, user)];
}

/* ---------- Images ---------- */
function readAsDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Shrink further than the real server would: browser storage is small.
function shrink(dataUrl, maxEdge = 1200) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxEdge / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve({ url: canvas.toDataURL("image/jpeg", 0.78), width: canvas.width, height: canvas.height });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

async function uploadImage(db, user, body) {
  const file = body && typeof body.get === "function" ? body.get("file") : null;
  if (!file) fail(400, "Choose an image to upload.");
  if (file.size > 5 * 1024 * 1024) fail(400, "Images must be 5 MB or smaller.");
  const result = await shrink(await readAsDataUrl(file));
  if (!result) fail(400, "That file is not a supported image.");
  const id = uuid();
  db.images[id] = { owner: user.id, url: result.url, width: result.width, height: result.height };
  return [201, { id, url: result.url, width: result.width, height: result.height }];
}

function dropUnusedImages(db) {
  const used = new Set([
    ...db.posts.map((p) => p.image_id).filter(Boolean),
    ...Object.values(db.profiles).map((p) => p.avatar).filter(Boolean),
  ]);
  Object.keys(db.images).forEach((id) => {
    if (!used.has(id)) delete db.images[id];
  });
}

/* ---------- Posts ---------- */
function postData(db, post, user) {
  const author = post.author_id ? userById(db, post.author_id) : null;
  return {
    id: post.id,
    author: author ? author.username : post.author_name,
    title: post.title,
    body: post.body,
    categories: post.categories,
    image: imageUrl(db, post.image_id) || post.image_path || null,
    createdAt: post.created_at,
    updatedAt: post.updated_at,
    likes: db.likes.filter((l) => l.post === post.id).length,
    liked: !!user && db.likes.some((l) => l.post === post.id && l.user === user.id),
    comments: db.comments.filter((c) => c.post === post.id).length,
    canEdit: !!user && (user.is_staff || post.author_id === user.id),
  };
}

function validatePost(db, user, body, partial) {
  const errors = {};
  const out = {};
  if (!partial || "title" in body) {
    const title = String(body.title || "").trim();
    if (title.length < 5) errors.title = ["Give your post a title (at least 5 characters)."];
    else if (title.length > 120) errors.title = ["Ensure this field has no more than 120 characters."];
    else out.title = title;
  }
  if (!partial || "body" in body) {
    const text = String(body.body || "").trim();
    if (text.length < 40) errors.body = ["Tell your story in at least 40 characters."];
    else out.body = text;
  }
  if (!partial || "categories" in body) {
    const cats = Array.isArray(body.categories) ? body.categories : [];
    const bad = cats.find((c) => !CATEGORIES.includes(c));
    if (!cats.length) errors.categories = ["This list may not be empty."];
    else if (bad) errors.categories = [`"${bad}" is not a valid choice.`];
    else out.categories = CATEGORIES.filter((c) => cats.includes(c));
  }
  if ("image_id" in body && body.image_id) {
    const img = db.images[body.image_id];
    if (!img || img.owner !== user.id) errors.image_id = ["Upload the image first."];
    else out.image_id = body.image_id;
  }
  if (Object.keys(errors).length) fail(400, errors);
  if (!partial && !out.image_id) fail(400, { image_id: ["Add a cover photo."] });
  return out;
}

function postList(db, user, query) {
  let posts = [...db.posts].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((p) => postData(db, p, user));
  const q = (query.get("q") || "").trim().toLowerCase();
  if (q) posts = posts.filter((p) => [p.title, p.body, p.author].some((v) => String(v).toLowerCase().includes(q)));
  const cat = query.get("cat");
  if (cat) posts = posts.filter((p) => p.categories.includes(cat));
  const author = query.get("author");
  if (author) posts = posts.filter((p) => p.author === author);
  return [200, posts];
}

function canDeleteComment(db, user, comment) {
  if (!user) return false;
  const post = db.posts.find((p) => p.id === comment.post);
  return user.is_staff || comment.user === user.id || (post && post.author_id === user.id);
}

function commentData(db, c, user) {
  const author = userById(db, c.user);
  return { id: c.id, author: author ? author.username : "", body: c.body, createdAt: c.created_at, canDelete: !!canDeleteComment(db, user, c) };
}

/* ---------- Trips ---------- */
function seatsLeft(db, tourId, date) {
  const taken = db.bookings
    .filter((b) => b.kind === "tour" && b.tour === tourId && b.status === "confirmed" && b.checkin === date)
    .reduce((sum, b) => sum + b.quantity, 0);
  return Math.max(SEATS_PER_DATE - taken, 0);
}

function roomsLeft(db, room, checkin, checkout) {
  const bookings = db.bookings.filter(
    (b) => b.kind === "hotel" && b.room === room.id && b.status === "confirmed" && b.checkin < checkout && b.checkout > checkin
  );
  let lowest = room.quantity;
  for (let night = checkin; night < checkout; night = addDays(night, 1)) {
    const taken = bookings.filter((b) => b.checkin <= night && night < b.checkout).reduce((s, b) => s + b.quantity, 0);
    lowest = Math.min(lowest, room.quantity - taken);
  }
  return Math.max(lowest, 0);
}

function validateLine(db, line) {
  if (line.checkin < today()) fail(409, "The date is in the past. Please choose a future date.");
  if (line.kind === "tour") {
    const tour = TOURS[line.tour];
    if (line.quantity < 1 || line.quantity > MAX_TICKETS) fail(409, `You can book between 1 and ${MAX_TICKETS} tickets.`);
    const left = seatsLeft(db, line.tour, line.checkin);
    if (line.quantity > left)
      fail(409, left ? `Only ${left} seat${left === 1 ? "" : "s"} left on ${tour.title} for that date.` : `${tour.title} is fully booked on that date.`);
  } else {
    const room = ROOMS[line.room];
    const hotel = HOTELS[room.hotel];
    if (!line.checkout || line.checkout <= line.checkin) fail(409, "Check-out must be at least one night after check-in.");
    if (daysBetween(line.checkin, line.checkout) > MAX_NIGHTS) fail(409, `Stays are limited to ${MAX_NIGHTS} nights.`);
    if (line.quantity < 1) fail(409, "Select at least one room.");
    const left = roomsLeft(db, room, line.checkin, line.checkout);
    if (line.quantity > left)
      fail(409, left
        ? `Only ${left} ${room.name} room${left === 1 ? "" : "s"} left at ${hotel.name} for those dates.`
        : `${room.name} rooms at ${hotel.name} are fully booked for those dates.`);
  }
}

const nights = (line) => (line.kind === "hotel" && line.checkout ? daysBetween(line.checkin, line.checkout) : 0);
const unitPrice = (line) => (line.kind === "tour" ? TOURS[line.tour].price : ROOMS[line.room].price);
const computeTotal = (line) => (line.kind === "tour" ? unitPrice(line) * line.quantity : unitPrice(line) * line.quantity * nights(line));

function lineData(line) {
  const isTour = line.kind === "tour";
  const room = isTour ? null : ROOMS[line.room];
  const hotel = room ? HOTELS[room.hotel] : null;
  return {
    id: line.id,
    type: line.kind,
    refId: isTour ? line.tour : room.hotel,
    roomid: line.room,
    name: isTour ? TOURS[line.tour].title : hotel.name,
    image: isTour ? TOURS[line.tour].image : hotel.image,
    roomtype: isTour ? "" : room.name,
    price: unitPrice(line),
    ticket: isTour ? line.quantity : null,
    totalrooms: isTour ? null : line.quantity,
    checkin: line.checkin,
    checkout: line.checkout,
    days: nights(line),
    total: computeTotal(line),
    contact: line.contact_name ? { name: line.contact_name, email: line.contact_email, phone: line.contact_phone } : null,
  };
}

function bookingData(b) {
  return {
    ...lineData(b),
    price: b.unit_price_paid,
    total: b.total,
    status: b.status,
    bookedAt: b.created_at,
    reference: b.reference,
    cancelled_at: b.cancelled_at,
  };
}

function cartData(db, user) {
  const items = db.cart.filter((c) => c.user === user.id);
  return { items: items.map(lineData), total: items.reduce((s, i) => s + computeTotal(i), 0) };
}

function addToCart(db, user, body) {
  const errors = {};
  const kind = body.type;
  const quantity = Number(body.quantity);
  if (kind !== "tour" && kind !== "hotel") errors.type = [`"${kind}" is not a valid choice.`];
  if (!Number.isInteger(quantity) || quantity < 1) errors.quantity = ["Ensure this value is greater than or equal to 1."];
  if (!isDate(body.checkin)) errors.checkin = ["Date has wrong format. Use YYYY-MM-DD."];
  if (Object.keys(errors).length) fail(400, errors);
  let contact = null;
  const line = { kind, tour: null, room: null, quantity, checkin: body.checkin, checkout: null };
  if (kind === "tour") {
    if (!TOURS[Number(body.refId)]) fail(400, { refId: ["Unknown tour."] });
    if (!body.contact) fail(400, { contact: ["Lead traveller details are required for tours."] });
    const c = body.contact;
    const cErrors = {};
    if (!String(c.name || "").trim()) cErrors.name = ["This field may not be blank."];
    if (!EMAIL.test(String(c.email || ""))) cErrors.email = ["Enter a valid email address."];
    if (!PHONE.test(String(c.phone || ""))) cErrors.phone = ["Enter a valid phone number."];
    if (Object.keys(cErrors).length) fail(400, { contact: cErrors });
    contact = { name: String(c.name).trim(), email: String(c.email).trim(), phone: String(c.phone).trim() };
    line.tour = Number(body.refId);
  } else {
    if (!ROOMS[Number(body.roomid)]) fail(400, { roomid: ["Unknown room type."] });
    if (!body.checkout) fail(400, { checkout: ["Check-out date is required."] });
    if (!isDate(body.checkout)) fail(400, { checkout: ["Date has wrong format. Use YYYY-MM-DD."] });
    line.room = Number(body.roomid);
    line.checkout = body.checkout;
  }
  const same = db.cart.find(
    (c) => c.user === user.id && c.kind === line.kind && c.tour === line.tour && c.room === line.room && c.checkin === line.checkin && c.checkout === line.checkout
  );
  const total = line.quantity + (same ? same.quantity : 0);
  validateLine(db, { ...line, quantity: total });
  if (same) {
    same.quantity = total;
    if (contact) Object.assign(same, { contact_name: contact.name, contact_email: contact.email, contact_phone: contact.phone });
  } else {
    db.cart.push({
      id: nextId(db, "cart"), user: user.id, ...line,
      contact_name: contact ? contact.name : "", contact_email: contact ? contact.email : "", contact_phone: contact ? contact.phone : "",
      created_at: now(),
    });
  }
  return [201, cartData(db, user)];
}

function checkout(db, user) {
  const items = db.cart.filter((c) => c.user === user.id);
  if (!items.length) fail(400, "Your cart is empty.");
  items.forEach((item) => {
    const peers = items
      .filter((o) => o.kind === item.kind && o.tour === item.tour && o.room === item.room && o.checkin === item.checkin && o.checkout === item.checkout)
      .reduce((s, o) => s + o.quantity, 0);
    validateLine(db, { ...item, quantity: peers });
  });
  const reference = uuid();
  const created = items.map((item) => ({
    id: nextId(db, "bookings"), user: user.id, kind: item.kind, tour: item.tour, room: item.room, quantity: item.quantity,
    checkin: item.checkin, checkout: item.checkout, contact_name: item.contact_name, contact_email: item.contact_email,
    contact_phone: item.contact_phone, unit_price_paid: unitPrice(item), total: computeTotal(item), status: "confirmed",
    reference, created_at: now(), cancelled_at: null,
  }));
  db.bookings.push(...created);
  db.cart = db.cart.filter((c) => c.user !== user.id);
  return [201, { reference, total: created.reduce((s, b) => s + b.total, 0), bookings: created.map(bookingData) }];
}

function userBookings(db, user) {
  return db.bookings
    .filter((b) => b.user === user.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .map(bookingData);
}

/* ---------- Reviews ---------- */
function canReview(db, user, kind, id) {
  if (!user) return false;
  return db.bookings.some((b) => {
    if (b.user !== user.id || b.status !== "confirmed") return false;
    if (kind === "tour") return b.kind === "tour" && b.tour === id && b.checkin < today();
    return b.kind === "hotel" && ROOMS[b.room].hotel === id && b.checkout <= today();
  });
}

function reviewData(db, r, user) {
  const author = userById(db, r.user);
  return { id: r.id, author: author ? author.username : "", rating: r.rating, text: r.text, createdAt: r.created_at, mine: !!user && r.user === user.id };
}

function summarise(list) {
  if (!list.length) return { average: null, count: 0 };
  return { average: Math.round((list.reduce((s, r) => s + r.rating, 0) / list.length) * 10) / 10, count: list.length };
}

function reviewTarget(params) {
  for (const [kind, table] of [["tour", TOURS], ["hotel", HOTELS]]) {
    const value = params[kind];
    if (value !== undefined && value !== null && value !== "") {
      const id = Number(value);
      return table[id] ? { kind, id } : null;
    }
  }
  return null;
}

/* ---------- Router ---------- */
const routes = [];
const route = (method, pattern, handler) => routes.push({ method, pattern, handler });

route("POST", /^\/auth\/register$/, ({ db, body }) => register(db, body));
route("POST", /^\/auth\/login$/, ({ db, body }) => login(db, body));
route("POST", /^\/auth\/logout$/, ({ db, user, token }) => {
  requireUser(user);
  delete db.tokens[token];
  return [204, null];
});
route("GET", /^\/auth\/me$/, ({ user }) => {
  const u = requireUser(user);
  return [200, { id: u.id, username: u.username, email: u.email }];
});
route("POST", /^\/auth\/password$/, ({ db, user, body }) => changePassword(db, requireUser(user), body));
route("POST", /^\/auth\/password\/reset$/, ({ db, body }) => resetRequest(db, body));
route("POST", /^\/auth\/password\/reset\/confirm$/, ({ db, body }) => resetConfirm(db, body));
route("GET", /^\/auth\/profile$/, ({ db, user }) => [200, profileData(db, requireUser(user))]);
route("PATCH", /^\/auth\/profile$/, ({ db, user, body }) => {
  const result = updateProfile(db, requireUser(user), body);
  dropUnusedImages(db);
  return result;
});

route("POST", /^\/api\/images\/$/, ({ db, user, body }) => uploadImage(db, requireUser(user), body));

route("GET", /^\/api\/posts\/$/, ({ db, user, query }) => postList(db, user, query));
route("GET", /^\/api\/posts\/categories\/$/, () => [200, CATEGORIES]);
route("POST", /^\/api\/posts\/$/, ({ db, user, body }) => {
  requireUser(user);
  const data = validatePost(db, user, body, false);
  const post = { id: nextId(db, "posts"), author_id: user.id, author_name: "", image_path: "", created_at: now(), updated_at: now(), ...data };
  db.posts.push(post);
  return [201, postData(db, post, user)];
});
route("GET", /^\/api\/posts\/(\d+)\/$/, ({ db, user, params }) => {
  const post = db.posts.find((p) => p.id === Number(params[0])) || notFound("Post");
  return [200, postData(db, post, user)];
});
route(["PATCH", "DELETE"], /^\/api\/posts\/(\d+)\/$/, ({ db, user, params, method, body }) => {
  requireUser(user);
  const post = db.posts.find((p) => p.id === Number(params[0])) || notFound("Post");
  if (!(user.is_staff || post.author_id === user.id)) fail(403, "You can only change your own posts.");
  if (method === "DELETE") {
    db.posts = db.posts.filter((p) => p.id !== post.id);
    db.likes = db.likes.filter((l) => l.post !== post.id);
    db.comments = db.comments.filter((c) => c.post !== post.id);
    dropUnusedImages(db);
    return [204, null];
  }
  Object.assign(post, validatePost(db, user, body, true), { updated_at: now() });
  dropUnusedImages(db);
  return [200, postData(db, post, user)];
});
route(["POST", "DELETE"], /^\/api\/posts\/(\d+)\/like\/$/, ({ db, user, params, method }) => {
  requireUser(user);
  const post = db.posts.find((p) => p.id === Number(params[0])) || notFound("Post");
  db.likes = db.likes.filter((l) => !(l.post === post.id && l.user === user.id));
  if (method === "POST") db.likes.push({ post: post.id, user: user.id });
  return [200, { likes: db.likes.filter((l) => l.post === post.id).length, liked: method === "POST" }];
});
route("GET", /^\/api\/posts\/(\d+)\/comments\/$/, ({ db, user, params }) => {
  const post = db.posts.find((p) => p.id === Number(params[0])) || notFound("Post");
  const list = db.comments.filter((c) => c.post === post.id).sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id - b.id);
  return [200, list.map((c) => commentData(db, c, user))];
});
route("POST", /^\/api\/posts\/(\d+)\/comments\/$/, ({ db, user, params, body }) => {
  requireUser(user);
  const post = db.posts.find((p) => p.id === Number(params[0])) || notFound("Post");
  const text = String(body.body || "").trim();
  if (text.length < 2) fail(400, { body: ["Write a comment first."] });
  if (text.length > 1000) fail(400, { body: ["Ensure this field has no more than 1000 characters."] });
  const comment = { id: nextId(db, "comments"), post: post.id, user: user.id, body: text, created_at: now() };
  db.comments.push(comment);
  return [201, commentData(db, comment, user)];
});
route("DELETE", /^\/api\/posts\/(\d+)\/comments\/(\d+)\/$/, ({ db, user, params }) => {
  requireUser(user);
  const comment = db.comments.find((c) => c.id === Number(params[1]) && c.post === Number(params[0])) || notFound("Comment");
  if (!canDeleteComment(db, user, comment)) fail(403, "You can't delete this comment.");
  db.comments = db.comments.filter((c) => c.id !== comment.id);
  return [204, null];
});

route("GET", /^\/api\/cart\/$/, ({ db, user }) => [200, cartData(db, requireUser(user))]);
route("POST", /^\/api\/cart\/$/, ({ db, user, body }) => addToCart(db, requireUser(user), body));
route("DELETE", /^\/api\/cart\/$/, ({ db, user }) => {
  requireUser(user);
  db.cart = db.cart.filter((c) => c.user !== user.id);
  return [200, cartData(db, user)];
});
route("DELETE", /^\/api\/cart\/(\d+)\/$/, ({ db, user, params }) => {
  requireUser(user);
  const before = db.cart.length;
  db.cart = db.cart.filter((c) => !(c.user === user.id && c.id === Number(params[0])));
  if (db.cart.length === before) notFound("Cart item");
  return [200, cartData(db, user)];
});
route("POST", /^\/api\/checkout\/$/, ({ db, user }) => checkout(db, requireUser(user)));
route("GET", /^\/api\/bookings\/$/, ({ db, user }) => [200, userBookings(db, requireUser(user))]);
route("POST", /^\/api\/bookings\/(\d+)\/cancel\/$/, ({ db, user, params }) => {
  requireUser(user);
  const booking = db.bookings.find((b) => b.user === user.id && b.id === Number(params[0])) || notFound("Booking");
  if (booking.status === "cancelled") fail(400, "This booking is already cancelled.");
  if (booking.checkin <= today()) fail(400, "Trips that have started or finished can no longer be cancelled.");
  booking.status = "cancelled";
  booking.cancelled_at = now();
  return [200, bookingData(booking)];
});
route("GET", /^\/api\/availability\/hotels\/(\d+)\/$/, ({ db, params, query }) => {
  const hotelId = Number(params[0]);
  if (!HOTELS[hotelId]) notFound("Hotel");
  const checkin = query.get("checkin");
  const checkout = query.get("checkout");
  if (!isDate(checkin) || !isDate(checkout) || checkout <= checkin)
    fail(400, "Provide checkin and checkout dates (checkout after checkin).");
  const rooms = Object.values(ROOMS).filter((r) => r.hotel === hotelId).sort((a, b) => a.id - b.id);
  return [200, { hotel: hotelId, rooms: rooms.map((r) => ({ roomid: r.id, left: roomsLeft(db, r, checkin, checkout), total: r.quantity })) }];
});
route("GET", /^\/api\/availability\/tours\/(\d+)\/$/, ({ db, params, query }) => {
  const tourId = Number(params[0]);
  if (!TOURS[tourId]) notFound("Tour");
  const date = query.get("date");
  if (!isDate(date)) fail(400, "Provide a date.");
  return [200, { tour: tourId, date, left: seatsLeft(db, tourId, date), total: SEATS_PER_DATE }];
});

route("GET", /^\/api\/reviews\/$/, ({ db, user, query }) => {
  const target = reviewTarget({ tour: query.get("tour"), hotel: query.get("hotel") });
  if (!target) fail(400, "Provide ?tour=<id> or ?hotel=<id>.");
  const list = db.reviews.filter((r) => r[target.kind] === target.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const mine = user ? list.find((r) => r.user === user.id) : null;
  return [200, {
    ...summarise(list),
    reviews: list.map((r) => reviewData(db, r, user)),
    canReview: canReview(db, user, target.kind, target.id),
    myReview: mine ? reviewData(db, mine, user) : null,
  }];
});
route("POST", /^\/api\/reviews\/$/, ({ db, user, body }) => {
  requireUser(user);
  const rating = Number(body.rating);
  const text = String(body.text || "").trim();
  const errors = {};
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) errors.rating = ["Choose a rating from 1 to 5."];
  if (text.length < 10) errors.text = ["Write at least a sentence (10 characters)."];
  else if (text.length > 2000) errors.text = ["Ensure this field has no more than 2000 characters."];
  if (Object.keys(errors).length) fail(400, errors);
  if (!!body.tour === !!body.hotel) fail(400, "Review either a tour or a hotel.");
  const target = reviewTarget({ tour: body.tour, hotel: body.hotel });
  if (!target) fail(400, "Unknown tour or hotel.");
  if (!canReview(db, user, target.kind, target.id)) fail(403, "You can review this after your trip is completed.");
  let review = db.reviews.find((r) => r.user === user.id && r[target.kind] === target.id);
  const created = !review;
  if (!review) {
    review = { id: nextId(db, "reviews"), user: user.id, kind: target.kind, tour: null, hotel: null, created_at: now() };
    review[target.kind] = target.id;
    db.reviews.push(review);
  }
  Object.assign(review, { rating, text });
  return [created ? 201 : 200, reviewData(db, review, user)];
});
route("GET", /^\/api\/reviews\/summary\/$/, ({ db }) => {
  const result = { tours: {}, hotels: {} };
  [["tours", "tour"], ["hotels", "hotel"]].forEach(([key, field]) => {
    const ids = [...new Set(db.reviews.map((r) => r[field]).filter((v) => v !== null && v !== undefined))];
    ids.forEach((id) => {
      result[key][id] = summarise(db.reviews.filter((r) => r[field] === id));
    });
  });
  return [200, result];
});
route("DELETE", /^\/api\/reviews\/(\d+)\/$/, ({ db, user, params }) => {
  requireUser(user);
  const review = db.reviews.find((r) => r.id === Number(params[0])) || notFound("Review");
  if (review.user !== user.id && !user.is_staff) fail(403, "You can only delete your own review.");
  db.reviews = db.reviews.filter((r) => r.id !== review.id);
  return [204, null];
});

const WISHLIST_TABLES = { destination: DESTINATIONS, tour: TOURS, hotel: HOTELS };
const wishData = (w) => ({ id: w.id, kind: w.kind, refId: w.ref_id, createdAt: w.created_at });
route("GET", /^\/api\/wishlist\/$/, ({ db, user }) => {
  requireUser(user);
  return [200, db.wishlist.filter((w) => w.user === user.id).sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id).map(wishData)];
});
route("POST", /^\/api\/wishlist\/$/, ({ db, user, body }) => {
  requireUser(user);
  const kind = body.kind;
  const refId = Number(body.refId);
  if (!WISHLIST_TABLES[kind] || !WISHLIST_TABLES[kind][refId]) fail(400, "Unknown item.");
  const existing = db.wishlist.find((w) => w.user === user.id && w.kind === kind && w.ref_id === refId);
  if (existing) return [200, wishData(existing)];
  if (db.wishlist.filter((w) => w.user === user.id).length >= MAX_WISHLIST) fail(400, `You can save up to ${MAX_WISHLIST} items.`);
  const item = { id: nextId(db, "wishlist"), user: user.id, kind, ref_id: refId, created_at: now() };
  db.wishlist.push(item);
  return [201, wishData(item)];
});
route("DELETE", /^\/api\/wishlist\/(\w+)\/(\d+)\/$/, ({ db, user, params }) => {
  requireUser(user);
  db.wishlist = db.wishlist.filter((w) => !(w.user === user.id && w.kind === params[0] && w.ref_id === Number(params[1])));
  return [204, null];
});

// No payment gateway on a static site: checkout uses the built-in demo card form.
route("GET", /^\/api\/payments\/config\/$/, () => [200, { provider: "demo", sandbox: true }]);
route("POST", /^\/api\/payments\/start\/$/, () => fail(400, "Online payments aren't available on the demo site. Use the card form instead."));
route("GET", /^\/api\/payments\/orders\/([\w-]+)\/$/, () => notFound("Order"));

const READ_ONLY = new Set(["GET", "HEAD", "OPTIONS"]);

// Handle one request. Returns { status, data } like an HTTP response would.
export async function demoRequest(path, { method = "GET", body, token } = {}) {
  const [pathname, search = ""] = String(path).split("?");
  const query = new URLSearchParams(search);
  // A short pause so loading states behave as they do against a real server.
  await new Promise((resolve) => setTimeout(resolve, 120));
  let db;
  try {
    db = await getDB();
  } catch (e) {
    return { status: 500, data: { detail: "The demo data couldn't be loaded." } };
  }
  const userId = token ? db.tokens[token] : undefined;
  if (token && userId === undefined) return { status: 401, data: { detail: "Invalid token." } };
  const user = userId !== undefined ? userById(db, userId) : null;

  const matches = routes.filter((r) => r.pattern.test(pathname));
  if (!matches.length) return { status: 404, data: { detail: "Not found." } };
  const match = matches.find((r) => (Array.isArray(r.method) ? r.method.includes(method) : r.method === method));
  if (!match) return { status: 405, data: { detail: `Method "${method}" not allowed.` } };

  // Work on a copy so a failed request leaves the stored data untouched.
  const draft = JSON.parse(JSON.stringify(db));
  const draftUser = user ? userById(draft, user.id) : null;
  try {
    const [status, data] = await match.handler({
      db: draft,
      user: draftUser,
      token,
      body: body || {},
      method,
      query,
      params: pathname.match(match.pattern).slice(1),
    });
    if (!READ_ONLY.has(method)) save(draft);
    return { status, data };
  } catch (err) {
    if (err instanceof HttpError) return { status: err.status, data: err.data };
    // eslint-disable-next-line no-console
    console.error(err);
    return { status: 500, data: { detail: "Something went wrong. Try again!" } };
  }
}

// Wipe everything this browser stored for the demo and start again.
export function resetDemoData() {
  cache = null;
  try {
    window.localStorage.removeItem(DB_KEY);
  } catch (e) {
    // ignore
  }
}
