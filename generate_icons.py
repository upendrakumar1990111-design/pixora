import os
import math
import zlib
import struct

def create_png(width, height, filepath):
    """Generates a custom Pixora gradient app icon PNG using pure Python."""
    raw_data = bytearray()

    for y in range(height):
        raw_data.append(0)  # PNG filter byte
        ny = y / height
        for x in range(width):
            nx = x / width

            # Rounded corner mask
            margin = 0.06
            radius = 0.22
            dx = max(abs(nx - 0.5) - (0.5 - margin - radius), 0.0)
            dy = max(abs(ny - 0.5) - (0.5 - margin - radius), 0.0)
            dist_corner = math.sqrt(dx * dx + dy * dy)

            if dist_corner > radius:
                # Dark app background (#0B1020) for maskable compatibility
                r, g, b, a = 11, 16, 32, 255
            else:
                # Diagonal gradient from Primary (#7C5CFF) to Secondary (#20D6C7)
                t = min(max((nx * 0.65 + ny * 0.55), 0.0), 1.0)
                r = int(124 * (1 - t) + 32 * t)
                g = int(92 * (1 - t) + 214 * t)
                b = int(255 * (1 - t) + 199 * t)
                a = 255

                # Inner dark glass card (#151C2E)
                if 0.18 <= nx <= 0.82 and 0.18 <= ny <= 0.82:
                    r = int(r * 0.25 + 21 * 0.75)
                    g = int(g * 0.25 + 28 * 0.75)
                    b = int(b * 0.25 + 46 * 0.75)

                # Teal Sun circle inside icon
                sun_dist = math.sqrt((nx - 0.37) ** 2 + (ny - 0.36) ** 2)
                if sun_dist <= 0.075:
                    r, g, b = 32, 214, 199

                # White Gallery Mountain peaks
                in_base = 0.25 <= nx <= 0.75 and ny <= 0.70
                peak1 = ny >= (0.48 + abs(nx - 0.40) * 1.15)
                peak2 = ny >= (0.43 + abs(nx - 0.60) * 1.10)
                if in_base and (peak1 or peak2):
                    r, g, b = 255, 255, 255

            raw_data.extend((r, g, b, a))

    def make_chunk(chunk_type, data):
        chunk = struct.pack('!I', len(data)) + chunk_type + data
        crc = zlib.crc32(chunk_type + data) & 0xffffffff
        return chunk + struct.pack('!I', crc)

    png_bytes = bytearray(b'\x89PNG\r\n\x1a\n')
    ihdr = struct.pack('!IIBBBBB', width, height, 8, 6, 0, 0, 0)
    png_bytes.extend(make_chunk(b'IHDR', ihdr))
    png_bytes.extend(make_chunk(b'IDAT', zlib.compress(bytes(raw_data), 9)))
    png_bytes.extend(make_chunk(b'IEND', b''))

    with open(filepath, 'wb') as f:
        f.write(png_bytes)


def create_svg(filepath):
    """Generates a razor-sharp SVG icon."""
    svg_code = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
    <rect width="512" height="512" rx="115" fill="url(#pixora_grad)"/>
    <rect x="84" y="84" width="344" height="344" rx="72" fill="#151C2E" fill-opacity="0.82"/>
    <circle cx="190" cy="184" r="38" fill="#20D6C7"/>
    <path d="M128 358L208 246L272 324L324 252L384 358H128Z" fill="#FFFFFF"/>
    <defs>
        <linearGradient id="pixora_grad" x1="0" y1="0" x2="512" y2="512" gradientUnits="userSpaceOnUse">
            <stop stop-color="#7C5CFF"/>
            <stop offset="1" stop-color="#20D6C7"/>
        </linearGradient>
    </defs>
</svg>'''
    with open(filepath, 'w', encoding='utf-8') as f:
        f.write(svg_code)


if __name__ == '__main__':
    icons_dir = os.path.join('static', 'icons')
    os.makedirs(icons_dir, exist_ok=True)

    print("Generating Pixora PWA Icons...")
    create_png(192, 192, os.path.join(icons_dir, 'icon-192.png'))
    create_png(512, 512, os.path.join(icons_dir, 'icon-512.png'))
    create_svg(os.path.join(icons_dir, 'icon.svg'))
    print("Done! Created icon-192.png, icon-512.png, and icon.svg in static/icons/")