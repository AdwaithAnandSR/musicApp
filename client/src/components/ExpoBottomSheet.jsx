import { useEffect, useImperativeHandle, useMemo, useRef } from "react";
import { BottomSheet } from "@expo/ui/community/bottom-sheet";

const DEFAULT_BACKGROUND_COLOR = "rgba(0, 0, 0, 0.8)";
const CLOSE_FALLBACK_TIMEOUT_MS = 500;

const clearCloseTimer = (closeTimerRef) => {
    if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
    }
};

const completeSheetClose = (state) => {
    clearCloseTimer(state.closeTimerRef);
    const wasActive = state.isOpenRef.current || state.isClosingRef.current;
    state.isOpenRef.current = false;
    state.isClosingRef.current = false;
    const action = state.pendingActionRef.current;
    state.pendingActionRef.current = null;

    if (wasActive) {
        state.onCloseRef.current?.();
    }
    action?.();
};

const requestSheetClose = (state, afterClose) => {
    if (!state.isOpenRef.current || state.isClosingRef.current) {
        return;
    }
    if (typeof afterClose === "function") {
        state.pendingActionRef.current = afterClose;
    }
    state.isOpenRef.current = false;
    state.isClosingRef.current = true;

    if (!state.sheetRef.current) {
        completeSheetClose(state);
        return;
    }

    clearCloseTimer(state.closeTimerRef);
    // Safety net in case the inner native sheet ref was not attached yet when closing.
    state.closeTimerRef.current = setTimeout(() => {
        if (state.isClosingRef.current) {
            completeSheetClose(state);
        }
    }, CLOSE_FALLBACK_TIMEOUT_MS);

    state.sheetRef.current.close();
};

/**
 * Shared `@expo/ui/community/bottom-sheet` wrapper bridging declarative
 * `visible` state with animated native `present()` / `close()` transitions and
 * optional post-dismiss callbacks.
 */
const ExpoBottomSheet = ({
    ref,
    visible,
    onClose,
    snapPoints,
    enableDynamicSizing = true,
    enablePanDownToClose = true,
    showDragHandle = true,
    backgroundColor = DEFAULT_BACKGROUND_COLOR,
    children,
}) => {
    const sheetRef = useRef(null);
    const isOpenRef = useRef(false);
    const isClosingRef = useRef(false);
    const pendingActionRef = useRef(null);
    const closeTimerRef = useRef(null);
    const onCloseRef = useRef(onClose);

    useEffect(() => {
        onCloseRef.current = onClose;
    }, [onClose]);

    useEffect(() => () => clearCloseTimer(closeTimerRef), []);

    useImperativeHandle(
        ref,
        () => ({
            close: (afterClose) =>
                requestSheetClose(
                    {
                        sheetRef,
                        isOpenRef,
                        isClosingRef,
                        pendingActionRef,
                        closeTimerRef,
                        onCloseRef,
                    },
                    afterClose,
                ),
        }),
        [],
    );

    useEffect(() => {
        const state = {
            sheetRef,
            isOpenRef,
            isClosingRef,
            pendingActionRef,
            closeTimerRef,
            onCloseRef,
        };

        if (visible) {
            if (!isOpenRef.current) {
                clearCloseTimer(closeTimerRef);
                isOpenRef.current = true;
                isClosingRef.current = false;
                pendingActionRef.current = null;
                sheetRef.current?.present();
            }
            return;
        }

        if (isOpenRef.current && !isClosingRef.current) {
            requestSheetClose(state);
        }
    }, [visible]);

    const handleNativeClose = () => {
        completeSheetClose({
            sheetRef,
            isOpenRef,
            isClosingRef,
            pendingActionRef,
            closeTimerRef,
            onCloseRef,
        });
    };

    const backgroundStyle = useMemo(
        () => ({ backgroundColor }),
        [backgroundColor],
    );

    return (
        <BottomSheet
            ref={sheetRef}
            index={-1}
            snapPoints={snapPoints}
            enableDynamicSizing={enableDynamicSizing}
            enablePanDownToClose={enablePanDownToClose}
            handleComponent={showDragHandle ? undefined : null}
            backgroundStyle={backgroundStyle}
            onClose={handleNativeClose}
        >
            {children}
        </BottomSheet>
    );
};

export default ExpoBottomSheet;
