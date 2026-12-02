export const updateCurrentTrackFavourite = (setState, songId, isFav) => {
  if (!songId) return;

  setState((state) => {
    const currentTrack = state.currentTrack;
    const currentId = currentTrack?._id || currentTrack?.id;
    if (currentId !== songId || currentTrack.isFav === isFav) return state;

    return {
      currentTrack: { ...currentTrack, isFav },
    };
  });
};
