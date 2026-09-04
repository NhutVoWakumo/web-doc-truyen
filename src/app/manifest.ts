import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Tàng Thư Các",
    short_name: "Tàng Thư Các",
    description: "Không gian đọc truyện huyền huyễn cá nhân.",
    start_url: "/",
    display: "standalone",
    background_color: "#172322",
    theme_color: "#172322",
    icons: [{ src: "/icon", sizes: "512x512", type: "image/png", purpose: "maskable" }],
  };
}
