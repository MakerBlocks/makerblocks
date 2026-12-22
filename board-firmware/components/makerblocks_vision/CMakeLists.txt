idf_component_register(
    SRCS "makerblocks_vision.cpp"
    INCLUDE_DIRS "include"
    PRIV_REQUIRES esp-dl human_face_detect hand_detect hand_gesture_recognition quirc
)
