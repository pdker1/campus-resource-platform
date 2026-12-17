export default [
    // home
    {
        path: "/home",
        component: () => import('@/pages/admin/Dashboard.vue'),
    },
    {
        path: "/",
        component: () => import('@/pages/admin/Dashboard.vue'),
    },
    // school
    {
        path: "school",
        component: (resolve) =>
            require(["@/pages/school/School"], resolve),
    },
    {
        path: "notification",
        component: (resolve) =>
            require(["@/pages/school/Notification"], resolve),
    },
    {
        path: "library",
        component: (resolve) => require(["@/pages/school/Library"], resolve),
    },
    {
        path: "seat",
        component: (resolve) => require(["@/pages/school/Seat"], resolve),
    },
    // receive
    {
        path: "receive",
        component: (resolve) => require(["@/pages/receive/Receive"], resolve),
    },
    {
        path: "receivefast",
        component: (resolve) => require(["@/pages/receive/ReceiveFast"], resolve),
    },
    {
        path: "receiveRule",
        component: (resolve) =>
            require(["@/pages/receive/ReceiveRule"], resolve),
    },

    // credit
    {
        path: "credit",
        component: () => import('@/pages/admin/Tools.vue'),
    },
    {
        path: "maintenance",
        component: () => import('@/pages/admin/Dispatch.vue'),
    },
    // feedback
    {
        path: "feedback",
        component: () => import('@/pages/admin/Tools.vue'),
    },
    // user
    {
        path: "user",
        component: () => import('@/pages/admin/Tools.vue'),
    },
    // settings
    {
        path: "settings",
        component: () => import('@/pages/admin/Tools.vue'),
    },
];
