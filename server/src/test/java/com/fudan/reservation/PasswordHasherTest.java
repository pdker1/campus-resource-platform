package com.fudan.reservation;

import com.fudan.reservation.security.PasswordHasher;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PasswordHasherTest {
    @Test void hashesUseIndependentSaltAndFullUnicodeInput() {
        PasswordHasher hasher=new PasswordHasher();
        String password="A1汉字😀";
        String first=hasher.hash(password), second=hasher.hash(password);
        assertNotEquals(first,second); assertTrue(first.length()<=255);
        assertTrue(hasher.matches(password,first)); assertFalse(hasher.matches(password+"x",first));
        assertFalse(hasher.matches(password,"plaintext"));
        assertTrue(first.startsWith("pbkdf2-sha256$600000$"));
    }
}
