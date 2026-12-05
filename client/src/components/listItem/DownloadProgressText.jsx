import { Text, StyleSheet } from "react-native";

import { useDownloadStatus } from "@store/appState.store.js";

const DownloadProgressText = ({ songId }) => {
    const downloadingData = useDownloadStatus(
        (state) => state.downloadingSongs[songId],
    );

    if (downloadingData?.status === "downloading") {
        return (
            <Text style={styles.statusText}>
                Downloading...{" "}
                {Math.round((downloadingData.progress || 0) * 100)}%
            </Text>
        );
    }

    if (downloadingData?.status === "pending") {
        return <Text style={styles.statusText}>Pending...</Text>;
    }

    return null;
};

const styles = StyleSheet.create({
    statusText: {
        color: "gray",
        fontSize: 12,
        marginTop: 4,
    },
});

export default DownloadProgressText;
