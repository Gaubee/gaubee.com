# Hawaii Lava Beach environment maps

- Asset: GiantCowFilms `Blazing Sun — Lava Beach`, captured in Hawaii as a 360° × 180° panorama
- License: Creative Commons 0 / Public Domain
- Source and license: https://giantcowfilms.com/2018/02/14/hdri-blazing-sun-lava-beach/
- Original 8K Radiance HDR download: https://f002.backblazeb2.com/file/giantcowfilms-hdris/Lava+Beach+Blazing+Sun++-+8k.hdr
  - Source size: 103,908,450 B (8192×4096); not shipped
- Runtime Radiance HDR: 1024×512, 1.6 MiB; SHA-256: `8074e7c5ebf53666234b05dfc45d6c71b44c9133b8af725f165b80b9f22db24f`
- Runtime tone-mapped equirectangular AVIF: 4096×2048, 817 KiB; SHA-256: `7e80553166ec9ca35e9a34819221ce291308a980ff1eb5b620c53eed310a5a85`

Both runtime maps were downsampled from the original in linear RGBE space. The Three.js room renders the 4K AVIF on its curved sky dome and uses the 1K HDR through PMREM as image-based lighting and PBR reflections. These assets live outside `static/reader/` because the reader-island bundle rebuilds and clears that output directory. The source author notes minor stitching/merging imperfections in the panorama.
