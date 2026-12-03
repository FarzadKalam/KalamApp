import React, { useEffect, useMemo, useState } from 'react';
import {
  getImagePreviewCandidates,
  reportImageTransformFailure,
  type ImagePreviewPreset,
} from '../../utils/imagePreview';

interface ResilientImageProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  preset?: ImagePreviewPreset;
  forcePreviewTransform?: boolean;
  allowOriginalFallback?: boolean;
}

const ResilientImage: React.FC<ResilientImageProps> = ({
  src,
  preset = 'card',
  forcePreviewTransform = false,
  allowOriginalFallback = true,
  onError,
  ...imgProps
}) => {
  const candidates = useMemo(
    () => {
      const urls = getImagePreviewCandidates(src, preset, { forceTransform: forcePreviewTransform });
      return allowOriginalFallback ? urls : urls.filter(url => url === src);
    },
    [allowOriginalFallback, forcePreviewTransform, preset, src]
  );
  const [candidateIndex, setCandidateIndex] = useState(0);

  useEffect(() => {
    setCandidateIndex(0);
  }, [candidates]);

  const resolvedSrc = candidates[candidateIndex] || src;

  return (
    <img
      {...imgProps}
      src={resolvedSrc}
      onError={(event) => {
        if (candidateIndex < candidates.length - 1) {
          reportImageTransformFailure(resolvedSrc);
          setCandidateIndex((value) => value + 1);
          return;
        }
        onError?.(event);
      }}
    />
  );
};

export default ResilientImage;
