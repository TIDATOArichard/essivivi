export type UserRole = "MANAGER" | "DRIVER" | "CLIENT";

export type DriverStatus =
  | "AVAILABLE"
  | "EN_ROUTE"
  | "PAUSED"
  | "OFFLINE"
  | "RESTOCKING";

export type OrderStatus =
  | "PENDING"
  | "ASSIGNED"
  | "ACCEPTED"
  | "RESTOCKING"
  | "EN_ROUTE"
  | "ARRIVED"
  | "DELIVERED"
  | "CANCELLED"
  | "QUEUED";

export type PaymentMethod = "CASH" | "TMONEY" | "FLOOZ";

export interface DriverProfileSummary {
  id: string;
  vehicle_type: "TRICYCLE" | "VAN" | "MOTO";
  vehicle_plate: string;
  max_capacity_crates: number;
  status: DriverStatus;
  current_lat: number;
  current_lng: number;
  rating_avg: number;
  rating_count: number;
  total_deliveries: number;
  total_earnings_fcfa: number;
  active_orders_count: number;
}

export interface ClientProfileSummary {
  id: string;
  business_name: string | null;
  client_type: string;
  default_address: string;
  zone_id: string | null;
  default_lat: number;
  default_lng: number;
  total_orders: number;
  total_spent_fcfa: number;
  regularity_score: number;
  loyalty_points: number;
}

export interface UserProfile {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  is_active: boolean;
  avatar_url: string | null;
  created_at: string;
  driver_profile?: DriverProfileSummary | null;
  client_profile?: ClientProfileSummary | null;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  expires_in: number;
  user: UserProfile;
}

export interface DemoAccount {
  label: string;
  role: UserRole;
  email: string;
  phone: string;
  password_hint: string;
  neighborhood: string;
  highlight: string;
}

export interface Zone {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  center_lat: number;
  center_lng: number;
  color_hex: string;
  base_delivery_fee_fcfa: number;
  polygon: {
    type: "Polygon";
    coordinates: number[][][];
  } | null;
}

export interface Warehouse {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  lat: number;
  lng: number;
  is_main: boolean;
}

export interface Product {
  id: string;
  sku: string;
  name: string;
  brand: string;
  category: "BEER" | "SODA" | "WATER" | "JUICE" | "ENERGY";
  packaging: string;
  volume_ml: number;
  unit_price_fcfa: number;
  crate_size: number;
  image_url: string;
  color_hex: string;
  model_3d_type: "BOTTLE" | "CAN" | "CRATE";
  model_3d_path: string;
  low_stock_threshold: number;
  description: string | null;
  is_active: boolean;
  warehouse_available: number;
  fleet_available: number;
  in_stock: boolean;
}

export interface OrderItem {
  id: string;
  product_id: string;
  product_sku: string;
  product_name: string;
  image_url: string;
  color_hex: string;
  quantity: number;
  unit_price_fcfa: number;
  line_total_fcfa: number;
}

export interface OrderDriverBrief {
  id: string;
  full_name: string;
  phone: string;
  vehicle_type: string;
  vehicle_plate: string;
  status: string;
  current_lat: number;
  current_lng: number;
  rating_avg: number;
}

export interface OrderPaymentBrief {
  id: string;
  method: PaymentMethod;
  provider: string;
  status: string;
  amount_fcfa: number;
  external_ref: string | null;
}

export interface OrderReview {
  id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface Order {
  id: string;
  order_number: string;
  status: OrderStatus;
  requires_restock: boolean;
  client_id: string;
  client_name: string;
  client_phone: string;
  zone_id: string | null;
  zone_name: string | null;
  warehouse_id: string | null;
  warehouse_name: string | null;
  delivery_address: string;
  delivery_lat: number;
  delivery_lng: number;
  subtotal_fcfa: number;
  delivery_fee_fcfa: number;
  driver_commission_fcfa: number;
  total_fcfa: number;
  payment_method: PaymentMethod;
  payment_status: "PENDING" | "PAID" | "FAILED" | "REFUNDED";
  confirmation_code: string;
  has_signature: boolean;
  delivery_notes: string | null;
  distance_km: number;
  estimated_eta_minutes: number;
  assignment_score: number | null;
  assignment_breakdown: Record<string, unknown> | null;
  driver: OrderDriverBrief | null;
  items: OrderItem[];
  latest_payment: OrderPaymentBrief | null;
  review: OrderReview | null;
  created_at: string;
  assigned_at: string | null;
  accepted_at: string | null;
  en_route_at: string | null;
  arrived_at: string | null;
  delivered_at: string | null;
}

export interface DriverStockBrief {
  product_id: string;
  product_sku: string;
  product_name: string;
  image_url: string;
  color_hex: string;
  quantity: number;
  reserved_quantity: number;
  available_quantity: number;
}

export interface DriverFleetItem {
  id: string;
  user_id: string;
  full_name: string;
  email: string;
  phone: string;
  is_active: boolean;
  vehicle_type: string;
  vehicle_plate: string;
  max_capacity_crates: number;
  status: DriverStatus;
  current_lat: number;
  current_lng: number;
  heading_deg: number;
  speed_kmh: number;
  last_location_at: string | null;
  rating_avg: number;
  rating_count: number;
  total_deliveries: number;
  total_earnings_fcfa: number;
  active_orders_count: number;
  stocks: DriverStockBrief[];
}

export interface DashboardOverview {
  active_orders_count: number;
  queued_orders_count: number;
  delivered_today_count: number;
  delivered_total_count: number;
  revenue_today_fcfa: number;
  revenue_total_fcfa: number;
  online_drivers_count: number;
  total_drivers_count: number;
  unresolved_alerts_count: number;
  revenue_by_zone: Array<{
    zone_name: string;
    revenue_fcfa: number;
    orders_count: number;
  }>;
  top_products: Array<{
    product_name: string;
    units_sold: number;
    revenue_fcfa: number;
    image_url?: string;
    color_hex: string;
  }>;
}

export interface ClientAnalyticsItem {
  user_id: string;
  full_name: string;
  business_name: string | null;
  client_type: string;
  email: string;
  phone: string;
  zone_name: string | null;
  default_address: string;
  total_orders: number;
  total_spent_fcfa: number;
  regularity_score: number;
  loyalty_points: number;
  composite_rank_score: number;
  favorite_products: Array<{
    product_id: string;
    product_name: string;
    brand?: string;
    image_url?: string;
    color_hex?: string;
    total_units: number;
  }>;
  recent_orders: Array<{
    id: string;
    order_number: string;
    status: string;
    total_fcfa: number;
    created_at: string;
  }>;
  last_order_at: string | null;
}

export interface ClientsAnalyticsReport {
  favorite_client: ClientAnalyticsItem | null;
  most_regular_clients: ClientAnalyticsItem[];
  most_frequent_clients: ClientAnalyticsItem[];
  clients_who_ordered: ClientAnalyticsItem[];
  global_favorite_products: Array<{
    product_id: string;
    product_name: string;
    brand?: string;
    image_url?: string;
    color_hex?: string;
    total_units: number;
  }>;
}
