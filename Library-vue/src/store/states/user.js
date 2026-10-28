export default {
    // 是否登陆
    hasLogin: false,
    // 是否有用户信息
    hasUserInfo: false,
    // 用户私密信息
    user: {
        userId: null,
        phoneNum: null,
        email: null,
        pwd: null,
        openId: null,
    },
    // 用户基本信息
    userInfo: {
        userId: null,
        openid: null,
        sessionKey: null,
        avatarUrl:
            "/avatar.svg",
        city: null,
        province: null,
        country: null,
        gender: null,
        language: null,
        nickName: "图书馆",
        age: null,
        syuId: null,
        background: null,
        userRecord: null,
    },
    userOnline: false,
};
