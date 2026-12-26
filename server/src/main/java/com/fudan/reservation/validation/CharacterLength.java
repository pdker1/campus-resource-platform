package com.fudan.reservation.validation;

import javax.validation.Constraint;
import javax.validation.Payload;
import javax.validation.ConstraintValidator;
import javax.validation.ConstraintValidatorContext;
import java.lang.annotation.*;

@Target({ElementType.FIELD, ElementType.PARAMETER})
@Retention(RetentionPolicy.RUNTIME)
@Constraint(validatedBy = CharacterLength.Validator.class)
public @interface CharacterLength {
    String message() default "字符长度超出允许范围";
    Class<?>[] groups() default {};
    Class<? extends Payload>[] payload() default {};
    int min() default 0;
    int max();

    class Validator implements ConstraintValidator<CharacterLength, String> {
        private int min;
        private int max;
        public void initialize(CharacterLength limit) { min = limit.min(); max = limit.max(); }
        public boolean isValid(String value, ConstraintValidatorContext context) {
            if (value == null) return true;
            int length = value.codePointCount(0, value.length());
            return length >= min && length <= max;
        }
    }
}
