package com.fudan.workflow.classroom;

import com.fasterxml.jackson.core.*;
import com.fasterxml.jackson.databind.*;
import java.io.IOException;

/** M2 string fields do not coerce JSON numbers or booleans into identifiers or text. */
public class ClassroomString extends JsonDeserializer<String> {
    @Override public String deserialize(JsonParser parser,DeserializationContext context)throws IOException {
        if(parser.currentToken()!=JsonToken.VALUE_STRING)throw JsonMappingException.from(parser,"字段必须为字符串");
        return parser.getText();
    }
}
