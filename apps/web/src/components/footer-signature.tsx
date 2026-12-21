import { WORDMARK_PATH } from "./brand";
import styles from "./footer-signature.module.css";

/** Tek bir vektörden beyaz gövde, sıcak kenar ve dış ışık katmanları. */
export function FooterSignature() {
  return (
    <div aria-hidden="true" className={styles.signature}>
      <svg viewBox="-10 -16 304.43 98" focusable="false" fillRule="evenodd" strokeLinejoin="round">
        <defs>
          <path id="itarel-signature" d={WORDMARK_PATH} />
          <linearGradient id="itarel-heat">
            <stop stopColor="#fff" />
            <stop offset=".11" stopColor="#fff" stopOpacity=".86" />
            <stop offset=".5" stopColor="#fff" stopOpacity=".07" />
            <stop offset=".77" stopColor="#fff" stopOpacity=".48" />
            <stop offset="1" stopColor="#fff" />
          </linearGradient>
          <mask id="itarel-falloff" x="-10%" y="-25%" width="120%" height="150%">
            <rect x="-10" y="-16" width="305" height="110" fill="url(#itarel-heat)" />
          </mask>
          <filter id="itarel-halo" x="-10%" y="-25%" width="120%" height="150%" colorInterpolationFilters="sRGB">
            {/* Alfa yoğunluğunu turuncu bir hale ve beyaz bir merkeze dönüştür. */}
            <feGaussianBlur in="SourceAlpha" stdDeviation="2.92" />
            <feColorMatrix values="0 0 0 1 0  0 0 0 1 0  0 0 0 1 0  0 0 0 0 1" />
            <feComponentTransfer>
              <feFuncR type="table" tableValues="0 .56 .93 1 1 1 1 1 1 1 1 1 1 1 1 1 1" />
              <feFuncG type="table" tableValues="0 .075 .17 .28 .45 .7 .51 .21 .28 .58 .8 .95 .99 1 1 1 1" />
              <feFuncB type="table" tableValues="0 0 0 .02 .07 .27 .11 .005 .02 .08 .38 .76 .96 1 1 1 1" />
            </feComponentTransfer>
          </filter>
          <filter id="itarel-soft" colorInterpolationFilters="sRGB">
            <feGaussianBlur stdDeviation=".35" />
          </filter>
        </defs>
        <use href="#itarel-signature" fill="white" stroke="#ff4b08" strokeWidth="1.15" filter="url(#itarel-soft)" />
        <use className={styles.halo} href="#itarel-signature" mask="url(#itarel-falloff)" filter="url(#itarel-halo)" />
      </svg>
    </div>
  );
}
