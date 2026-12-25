interface ToveMonogramProps {
  className?: string
  color?: string
}

export default function ToveMonogram({
  className = 'w-10 h-10',
  color = 'currentColor',
}: ToveMonogramProps) {
  return (
    <svg
      viewBox="0 0 120 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Tove Heritage Monogram"
    >
      {/* Rose bloom nestled in upper center */}
      <g fill={color}>
        <path d="M60 12C54 12 49.5 16.5 49.5 22.5C49.5 28 54 32 60 32C66 32 70.5 28 70.5 22.5C70.5 16.5 66 12 60 12ZM60 16.2C62.2 16.2 63.8 17.6 63.8 19.6C63.8 21.5 62.2 22.9 60 22.9C57.8 22.9 56.2 21.5 56.2 19.6C56.2 17.6 57.8 16.2 60 16.2Z" />
        <path d="M51 24C47.5 26 46 30 48.5 33.5C51.2 37.2 55.8 36.2 60 36.2C64.2 36.2 68.8 37.2 71.5 33.5C74 30 72.5 26 69 24C67.5 28.5 64.2 31 60 31C55.8 31 52.5 28.5 51 24Z" />
        <rect x="58.4" y="34" width="3.2" height="14" />
        <path d="M58.4 42C53 41 49.5 38 48 35C52 35.5 55.5 37.5 58.4 40.5V42Z" />
        <path d="M61.6 42C67 41 70.5 38 72 35C68 35.5 64.5 37.5 61.6 40.5V42Z" />
      </g>

      {/* Interlocking T + H Monogram */}
      <g fill={color}>
        <path d="M12 48C22 44 38 42.5 50 42.5H70C82 42.5 98 44 108 48L104 56C95 52.5 82 51 70 51H50C38 51 25 52.5 16 56L12 48Z" />
        <path d="M27 32H44V35.5C41.5 36.2 40.5 37.8 40.5 41V118C40.5 121.2 41.5 122.8 44 123.5V127H27V123.5C29.5 122.8 30.5 121.2 30.5 118V41C30.5 37.8 29.5 36.2 27 35.5V32Z" />
        <path d="M76 32H93V35.5C90.5 36.2 89.5 37.8 89.5 41V118C89.5 121.2 90.5 122.8 93 123.5V127H76V123.5C78.5 122.8 79.5 121.2 79.5 118V41C79.5 37.8 78.5 36.2 76 35.5V32Z" />
        <path d="M36 74H84V84H65V118C65 121.2 66.2 122.8 69 123.5V127H51V123.5C53.8 122.8 55 121.2 55 118V84H36V74Z" />
        <rect x="55" y="47" width="10" height="30" />
      </g>
    </svg>
  )
}
