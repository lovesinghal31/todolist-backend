import mongoose,{Schema} from "mongoose";
import mongooseAggregatePaginate from "mongoose-aggregate-paginate-v2";

const todoSchema = new Schema({
    title: {
        type: String,
        required: [true, "Title is required"],
        trim: true,
    },
    description: {
        type: String,
        trim: true,
    },
    isCompleted: {
        type: Boolean,
        default: false,
    },
    dueDate: {
        type: Date,
    },
    priority: {
        type: String,
        enum: ["low", "medium", "high"],
        default: "medium",
    },
    user: {
        type: Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
},{timestamps:true});

todoSchema.plugin(mongooseAggregatePaginate)

export const Todo = mongoose.model("Todo", todoSchema);