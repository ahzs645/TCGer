import { forwardRef, type CSSProperties, type ImgHTMLAttributes } from "react";

export interface ImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, "src" | "alt" | "width" | "height"> {
  src: string;
  alt: string;
  width?: number | `${number}`;
  height?: number | `${number}`;
  /** Stretch to the nearest positioned ancestor instead of using width and height. */
  fill?: boolean;
  /** Load immediately rather than when the image nears the viewport. */
  priority?: boolean;
  /** Accepted for compatibility; images are always served as authored. */
  unoptimized?: boolean;
  quality?: number;
}

const fillStyle: CSSProperties = { position: "absolute", inset: 0, width: "100%", height: "100%" };

/** An `<img>` with layout-stable sizing and lazy loading by default. */
const Image = forwardRef<HTMLImageElement, ImageProps>(function Image(
  { src, alt, width, height, fill, priority, unoptimized: _unoptimized, quality: _quality, style, loading, ...rest },
  ref,
) {
  return (
    <img
      ref={ref}
      src={src}
      alt={alt}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      loading={loading ?? (priority ? "eager" : "lazy")}
      decoding="async"
      style={{ color: "transparent", ...(fill ? fillStyle : undefined), ...style }}
      {...rest}
    />
  );
});

export default Image;
